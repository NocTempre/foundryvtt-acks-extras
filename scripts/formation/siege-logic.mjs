// @ts-check
/**
 * A siege of a place, day by day (RR 473-485): what the stronghold holds, who
 * closes it off, what a day of engines, mines and repairs does to its walls and
 * stores, and how long the whole takes where only that matters. Pure: every
 * figure is passed in from the imported `sieges` tables, and one not read
 * counts for nothing.
 */

/** @typedef {import("./battle-logic.mjs").SideKey} SideKey */
/** @typedef {"wood" | "stone"} Material */
/** @typedef {{id: string, side: SideKey, engine: string, count: number, firing: boolean}} EngineRow Engines of one kind an army has; `firing` where they bombard. */
/** @typedef {{id: string, name: string, rate: number, counter: number, done: number, petard: string}} Mine `rate` and `counter` are the gold a day of digging and of the countermine against it. */
/** @typedef {{id: string, name: string, material: Material, value: number | null, shp: number | null, capacity: number | null, dealt: number, mended: number, opened: number, site: string, land: number, navy: number, ships: number, feet: number, blockaded: boolean, besiegers: number, defenders: number, attacker: number, defender: number, prepared: number, stores: number, weekly: number | null, repair: number, ammunition: number, spent: number, days: number, length: number | null, brief: boolean, engines: EngineRow[], mines: Mine[]}} Siege */
/** @typedef {{id: string, name: string, wood: number | null, stone: number | null, ammo: number | null, range: number | null}} Bombard */
/** @typedef {{id: string, name: string, woodBase: string, woodTimes: number, stoneBase: string, stoneTimes: number}} SpellRow A blank base takes the damage the spell dealt. */
/** @typedef {{id: string, name: string, size: number | null, br: number | null}} EngineWorth How many make a unit, and its rating. */
/** @typedef {{id: string, name: string, per: number, units: number | null}} Bonus */
/** @typedef {{id: string, max: number | null, days: (number | null)[]}} DurationRow */
/** @typedef {{id: string, name: string, times: number | null}} SiteRow */
/** @typedef {Partial<Record<"gpPerShp" | "shpPerUnit" | "woodShare" | "breach" | "unitsPer" | "shipsPer" | "feetPer" | "minUnits" | "minShips" | "wallGp" | "wallFeet" | "encircled" | "stores" | "storesWeeks" | "storesPrep" | "storesMost" | "smuggled" | "sabotaged" | "extra" | "spellWood" | "spellStone" | "spellFeet" | "hugeWood" | "hugeStone" | "giganticStone" | "mineGp" | "mineTimes" | "petardTimes" | "accident" | "arsonTimes" | "arsonStone" | "repairWood" | "repairStone" | "repairShare" | "artillery" | "missile" | "melee" | "repeats" | "wall" | "mounted" | "hook" | "through" | "climbing" | "defending", number>>} SiegeFigures */

export const MATERIALS = Object.freeze(/** @type {const} */ (["stone", "wood"]));

/** The pieces a siege is fought with, in the page's order (RR 480); the first of them throw stones and bolts. */
export const ARTILLERY = Object.freeze(["lightBallista", "repeatingBallista", "mediumBallista", "heavyBallista", "lightCatapult", "mediumCatapult", "heavyCatapult", "lightTrebuchet", "mediumTrebuchet", "heavyTrebuchet"]);
const EQUIPMENT = Object.freeze(["ram", "cauldron", "hoist", "gallery", "mantlet", "ramCatcher", "screw", "hook", "standardTower", "largeTower", "hugeTower"]);
export const ENGINES = Object.freeze([...ARTILLERY, ...EQUIPMENT]);
/** The bombardment table's rows (RR 475) and the bonus table's (RR 485), each by the engines it counts. */
export const BOMBARDS = Object.freeze(ARTILLERY.filter((id) => id !== "repeatingBallista"));
export const BONUSES = Object.freeze([["lightBallista", "repeatingBallista"], ["mediumBallista"], ["heavyBallista"], ["ram", "screw"], ["lightCatapult"], ["mediumCatapult"], ["heavyCatapult"], ["hoist"], ["standardTower"], ["largeTower"], ["hugeTower"], ["lightTrebuchet"], ["mediumTrebuchet"], ["heavyTrebuchet"]]);
/** Ground that slows a siege, in the page's order (RR 484). */
export const SITES = Object.freeze(["mountain", "island", "peninsula", "riverbank"]);
/** Creatures whose blows a wall feels, by size (RR 477). */
export const BRUTES = Object.freeze(["huge", "gigantic", "colossal"]);
/** What agents of either army can try (RR 475, 477-478). */
export const HIJINKS = Object.freeze(["smuggling", "sabotage", "arson", "subversion"]);

const PERCENT = 100;
const WEEK = 7;

/* ------------------------- the stronghold ------------------------- */

/**
 * What a stronghold nobody mapped has, from its price (RR 473): wood has a share of stone's points and holds as many.
 * @param {number} value
 * @param {Material} material
 * @param {SiegeFigures} figures
 * @returns {{shp: number, capacity: number} | null} null where the page's figures were not read
 */
export function estimate(value, material, { gpPerShp, shpPerUnit, woodShare = 1 }) {
  if (!gpPerShp || !shpPerUnit) return null;
  const stone = Math.ceil(value / gpPerShp);
  return { shp: material === "wood" ? Math.ceil(stone * woodShare) : stone, capacity: Math.ceil(stone / shpPerUnit) };
}

/** The damage that stands, and the points left. */
const damageOf = (/** @type {Siege} */ { dealt, mended }) => Math.max(0, dealt - mended);
export const standing = (/** @type {Siege} */ siege) => Math.max(0, (siege.shp ?? 0) - damageOf(siege));
/** The breaches in the walls: those the damage made, and those opened from within. */
export const breachesOf = (/** @type {Siege} */ siege, /** @type {SiegeFigures} */ { breach }) => (breach ? Math.floor(damageOf(siege) / breach) : 0) + siege.opened;

/** The siege once its walls take more, never past what they have. */
export const battered = (/** @type {Siege} */ siege, /** @type {number} */ shp) => ({ ...siege, dealt: siege.dealt + Math.min(standing(siege), Math.max(0, Math.round(shp))) });

/* ------------------------- closing it off ------------------------- */

/**
 * What closes the stronghold off (RR 474): units for the walls on land, fewer for each length of works, and ships for those on water.
 * @param {Siege} siege
 * @param {SiegeFigures} figures
 */
export function blockadeNeeds({ capacity, land, navy, feet }, { unitsPer = 0, shipsPer = 0, feetPer, minUnits = 0, minShips = 0, wallGp = 0, wallFeet }) {
  const dry = ((capacity ?? 0) * land) / PERCENT;
  const wet = (capacity ?? 0) - dry;
  const all = dry > 0 ? Math.max(minUnits, Math.ceil(dry * unitsPer)) : 0;
  const saved = feetPer ? Math.floor(feet / feetPer) * unitsPer : 0;
  const round = feetPer && unitsPer ? Math.ceil(all / unitsPer) * feetPer : 0;
  return {
    units: Math.max(0, all - saved),
    ships: wet > 0 ? Math.max(minShips, Math.ceil(wet * shipsPer)) + navy : 0,
    round, cost: wallFeet ? (round / wallFeet) * wallGp : 0,
    encircled: all > 0 && saved >= all,
  };
}

/** The value of the stores a stronghold holds when the blockade closes, after so many weeks to prepare (RR 475). */
export const storesAtStart = (/** @type {Siege} */ { capacity, prepared }, /** @type {SiegeFigures} */ { stores = 0, storesPrep = 0, storesMost = Number.POSITIVE_INFINITY }) => (capacity ?? 0) * Math.min(stores + storesPrep * prepared, storesMost);
/** What the garrison eats in a week: as typed, or its units' share of the page's default stores. */
export const weeklyCost = (/** @type {Siege} */ { weekly, defenders }, /** @type {SiegeFigures} */ { stores = 0, storesWeeks }) => weekly ?? (storesWeeks ? (defenders * stores) / storesWeeks : 0);

/* ------------------------- wearing it down ------------------------- */

/** @typedef {{row: EngineRow, name: string, shp: number, gp: number}} Shelling */

/**
 * What the besieger's firing engines do in a day, with so much of their ammunition at hand (RR 475-476).
 * @param {Siege} siege
 * @param {Bombard[]} table
 * @returns {Shelling[]}
 */
export function shelling({ engines, material, ammunition }, table) {
  const share = Math.min(1, Math.max(0, ammunition / PERCENT));
  return engines.filter(({ side, firing, count }) => side === "a" && firing && count > 0).flatMap((row) => {
    const piece = table.find(({ id }) => id === row.engine);
    return piece ? [{ row, name: piece.name, shp: Math.round(row.count * (piece[material] ?? 0) * share), gp: row.count * (piece.ammo ?? 0) * share }] : [];
  });
}

/** How much more the defenders may mend, and how much a night's work mends (RR 478). */
function mending(/** @type {Siege} */ siege, /** @type {SiegeFigures} */ { repairWood = 0, repairStone = 0, repairShare = 0 }) {
  const most = Math.max(0, Math.floor(siege.dealt * repairShare) - siege.mended);
  return Math.min(most, Math.floor(siege.repair * (siege.material === "wood" ? repairWood : repairStone)));
}

/** The days a mine still takes; null where nobody digs it. */
export const mineDays = (/** @type {Mine} */ { rate, counter, done }, /** @type {SiegeFigures} */ { mineGp }) => (mineGp && rate > counter ? Math.max(0, Math.ceil((mineGp - done) / (rate - counter))) : null);
export const isDug = (/** @type {Mine} */ { done }, /** @type {SiegeFigures} */ { mineGp }) => mineGp !== undefined && done >= mineGp;

/**
 * One day of the siege: the engines, the digging, the stores and the night's repairs. A siege settled by the table wears down evenly over its length instead (RR 484).
 * @param {Siege} siege
 * @param {{bombard: Bombard[], figures: SiegeFigures}} tables
 * @returns {{siege: Siege, shp: number, gp: number, mended: number}}
 */
export function dayOf(siege, { bombard, figures }) {
  const days = siege.days + 1;
  if (siege.brief && siege.length) {
    const due = Math.min(siege.shp ?? 0, Math.round(((siege.shp ?? 0) * days) / siege.length));
    const shp = Math.max(0, due - damageOf(siege));
    return { siege: { ...battered(siege, shp), days }, shp, gp: 0, mended: 0 };
  }
  const shells = shelling(siege, bombard);
  const [shp, gp] = [shells.reduce((sum, one) => sum + one.shp, 0), shells.reduce((sum, one) => sum + one.gp, 0)];
  const hit = battered(siege, shp);
  const mended = mending(hit, figures);
  const eaten = siege.blockaded ? weeklyCost(siege, figures) / WEEK : 0;
  const mines = siege.mines.map((mine) => ({ ...mine, done: Math.min(figures.mineGp ?? mine.done, mine.done + Math.max(0, mine.rate - mine.counter)) }));
  return { siege: { ...hit, days, mended: hit.mended + mended, spent: siege.spent + gp, stores: Math.max(0, siege.stores - eaten), mines }, shp: hit.dealt - siege.dealt, gp, mended };
}
/** Whether a week of the siege ends with this day. */
export const endsWeek = (/** @type {Siege} */ { days }) => days > 0 && days % WEEK === 0;

/**
 * What a creature's blows or a spell's harm come to on the walls (RR 476-477).
 * @param {string} source
 * @param {{material: Material, dealt: number, feet: number | null, figures: SiegeFigures}} how `feet` is the area of the structure a spell reached
 */
export function woundOf(source, { material, dealt, feet, figures }) {
  const wood = material === "wood";
  const shares = /** @type {Record<string, number | undefined>} */ ({ huge: wood ? figures.hugeWood : figures.hugeStone, gigantic: wood ? 1 : figures.giganticStone, colossal: 1 });
  if (source in shares) return Math.floor(dealt * (shares[source] ?? 0));
  const by = wood ? figures.spellWood : figures.spellStone;
  const wide = feet && figures.spellFeet ? Math.max(1, feet / figures.spellFeet) : 1;
  return by ? Math.floor((dealt * wide) / by) : 0;
}

/* ------------------------- agents ------------------------- */

/**
 * What an agent throws against (RR 475, 477-478): the leader who guards against them, a closed circle of works, and the larger haul asked for.
 * @param {string} kind
 * @param {{siege: Siege, extra: number, figures: SiegeFigures}} how
 */
export function hijinkParts(kind, { siege, extra, figures }) {
  const guard = kind === "smuggling" ? siege.attacker : siege.defender;
  return [
    { id: "guard", value: 0 - guard },
    { id: "encircled", value: kind === "smuggling" && blockadeNeeds(siege, figures).encircled ? 0 - (figures.encircled ?? 0) : 0 },
    { id: "extra", value: 0 - extra * (figures.extra ?? 0) },
  ].filter(({ value }) => value !== 0);
}

/* ------------------------- how long it takes ------------------------- */

/** The units an army's engines count as (RR 484-485). */
function bonusUnits(/** @type {EngineRow[]} */ engines, /** @type {SideKey} */ side, /** @type {Bonus[]} */ table) {
  return table.reduce((sum, { units, per }, i) => {
    const count = engines.filter((row) => row.side === side && BONUSES[i]?.includes(row.engine)).reduce((all, row) => all + row.count, 0);
    return sum + Math.floor(count / Math.max(1, per)) * (units ?? 0);
  }, 0);
}

/**
 * How many days a siege takes (RR 484): the stronghold's points against the besieger's advantage in units.
 * @param {Siege} siege
 * @param {{bonus: Bonus[], advantages: {from: number}[], duration: DurationRow[], sites: SiteRow[]}} tables
 * @returns {{a: number, b: number, advantage: number, times: number, days: number | null}} no days where the besieger is too weak
 */
export function lengthOf(siege, { bonus, advantages, duration, sites }) {
  const [a, b] = [siege.besiegers + bonusUnits(siege.engines, "a", bonus), siege.defenders + bonusUnits(siege.engines, "b", bonus)];
  const advantage = a - b;
  const at = advantages.findLastIndex(({ from }) => advantage >= from);
  const row = duration.find(({ max }) => max === null || (siege.shp ?? 0) <= max);
  const times = sites.find(({ id }) => id === siege.site)?.times ?? 1;
  const days = at === -1 ? null : row?.days[at] ?? null;
  return { a, b, advantage, times, days: days === null ? null : days * times };
}

/* ------------------------- the assault ------------------------- */

/**
 * The engines of an army as units of an assault, whole units only (RR 480).
 * @param {EngineRow[]} engines
 * @param {EngineWorth[]} table
 * @returns {{side: SideKey, engine: string, name: string, size: number, br: number | null}[]}
 */
export const engineUnits = (engines, table) => engines.flatMap(({ side, engine, count }) => {
  const worth = table.find(({ id }) => id === engine);
  if (!worth?.size) return [];
  const { name, size, br } = worth;
  return Array.from({ length: Math.floor(count / size) }, () => ({ side, engine, name, size, br }));
});
