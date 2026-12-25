// @ts-check
/**
 * A battle between two armies, zone by zone (RR 461-471): which situation two
 * stances make, the throws of a phase, who falls to the hits, when an army
 * breaks and how each unit takes it, and what is left of both when it ends. Pure:
 * every rating, target, modifier and share is passed in from the imported
 * `battles` tables, and one not read counts for nothing. An assault on a stronghold is the same battle
 * with one zone, the walls (RR 478-482), and engines among its units.
 */

/** @typedef {"a" | "b"} SideKey */
/** @typedef {"right" | "center" | "left"} Zone */
/** @typedef {"infantry" | "lightInfantry" | "cavalry" | "lightCavalry" | "flyer" | "artillery" | "engine"} UnitKind */
/** @typedef {"steady" | "wavering" | "disordered" | "rallied" | "routed" | "destroyed"} UnitState */
/** @typedef {{id: string, side: SideKey, name: string, kind: UnitKind, troops: number | null, br: number | null, zone: string, missile: boolean, loose: boolean, led: boolean, officer: number | null, morale: number, wage: number | null, xp: number | null, state: UnitState, left: number | null, breach: boolean, engine: string, uuid: string, groupUuid: string, stackKey: string, written: boolean}} Unit One counter of an army; `breach` where it goes in through one, `engine` which piece it works, `uuid` the creature it is, `groupUuid` and `stackKey` the company it came from and `written` once its losses are back there. */
/** @typedef {{name: string, stance: string, strategic: number, leader: boolean, morale: number, right: number | null, center: number | null, left: number | null, surprised: boolean, ground: boolean, trapped: boolean, homeland: number, attack: number, relief: number, fresh: number}} Side `fresh` is how many of its units were destroyed or disordered this turn. */
/** @typedef {{id: string, name: string, awareness: string, situation: string, terrain: string, stage: string, turn: number, step: number, loser: string, chase: number | null, assault: boolean, dungeon: boolean, capacity: number | null, breaches: number, a: Side, b: Side, units: Unit[]}} Battle */
/** @typedef {{id: string, name: string, value: number | null, share?: number | null}} ModifierRow */
/** @typedef {Partial<Record<"goodAt" | "goodBr" | "greatAt" | "greatBr" | "missile" | "melee" | "open" | "broken" | "close" | "loose" | "groups" | "heroPer" | "heroRound" | "classAbilities" | "casterAbilities" | "breakShare" | "waver" | "rally" | "unscreened" | "perTurn" | "always" | "destroyedDead" | "routedDead" | "routedHurt" | "deserted" | "taken" | "winnerOfficer" | "loserOfficer" | "wageMonths" | "prisonerGp" | "leaderShare" | "troopXp" | "artillery" | "wall" | "mounted" | "unitMen" | "unitLarge" | "unitGigantic" | "calamityLost" | "calamityMore" | "restWeeks" | "hook" | "repeats", number>>} Figures */
/** @typedef {{attack: ModifierRow[], moraleBands: {id: string, min: number | null, max: number | null}[], moraleModifiers: ModifierRow[], pursuit: {id: string, target: number | null}[], figures: Figures}} BattleTables */
/** @typedef {{id: string, value: number}} Part One modifier that applies. */

const PERCENT = 100;

export const SIDES = Object.freeze(/** @type {const} */ (["a", "b"]));
export const STANCES = Object.freeze(["offensive", "defensive", "evasive"]);
export const AWARENESS = Object.freeze(["both", "none", "one"]);
/** The zones a unit can stand in; `off` is not yet on the field. */
export const ZONES = Object.freeze(["right", "center", "left", "reserve", "off"]);
export const UNIT_KINDS = Object.freeze(/** @type {const} */ (["infantry", "lightInfantry", "cavalry", "lightCavalry", "flyer", "artillery", "engine"]));
export const UNIT_STATES = Object.freeze(/** @type {const} */ (["steady", "wavering", "disordered", "rallied", "routed", "destroyed"]));
export const STAGES = Object.freeze(["fight", "pursuit", "aftermath", "done"]);

/** The peoples whose units the ratings are listed for, in the page's order (RR 463). */
export const PEOPLES = Object.freeze(["human", "dwarf", "elf", "kobold", "goblin", "orc", "hobgoblin", "gnoll", "lizardman", "bugbear", "ogre"]);

/** The kinds of troops in the page's order (RR 463), and how each fights (RR 462). */
export const TROOPS = Object.freeze(/** @type {{id: string, kind: UnitKind, missile?: boolean, loose?: boolean}[]} */ ([
  { id: "conscript", kind: "infantry" },
  { id: "lightInfantry", kind: "lightInfantry", loose: true },
  { id: "heavyInfantry", kind: "infantry" },
  { id: "slinger", kind: "lightInfantry", missile: true, loose: true },
  { id: "bowman", kind: "lightInfantry", missile: true, loose: true },
  { id: "compositeBowman", kind: "infantry", missile: true },
  { id: "crossbowman", kind: "infantry", missile: true },
  { id: "longbowman", kind: "infantry", missile: true },
  { id: "lightCavalry", kind: "lightCavalry", loose: true },
  { id: "horseArcher", kind: "lightCavalry", missile: true, loose: true },
  { id: "mediumCavalry", kind: "cavalry" },
  { id: "heavyCavalry", kind: "cavalry" },
  { id: "cataphractCavalry", kind: "cavalry" },
  { id: "camelArcher", kind: "cavalry", missile: true },
  { id: "camelLancer", kind: "cavalry" },
  { id: "warElephant", kind: "cavalry" },
  { id: "mountedCrossbowman", kind: "cavalry", missile: true },
  { id: "beastRider", kind: "cavalry" },
]));

/** What each row of the attack, morale and pursuit tables stands for, in the page's order (RR 465, 468, 469). */
export const ATTACK_IDS = Object.freeze(["led", "broken", "surprised", "ground"]);
export const MORALE_IDS = Object.freeze(["leader", "lostSome", "lostMost", "destroyedMore", "lostMore", "trapped", "homeland", "officer", "shaken", "gap"]);
export const MORALE_RESULTS = Object.freeze(["rout", "flee", "waver", "stand", "rally"]);
export const PURSUIT_KINDS = Object.freeze(["swift", "cavalry", "lightInfantry", "infantry"]);

/** The ground a battle is fought on in the page's order (RR 466), and how readily reinforcements cross it (RR 465). */
export const TERRAINS = Object.freeze({
  barrens: "broken", desertRocky: "broken", desertSandy: "broken", forestTaiga: "close", forestDeciduous: "close", grassland: "open", steppe: "open", hillsForested: "broken", hillsRocky: "broken",
  jungle: "close", mountainsForested: "close", mountainsRocky: "close", scrubLow: "open", scrubHigh: "open", swampMarshy: "close", swampScrubby: "close", swampForested: "close",
});

/* ------------------------- what the two armies meet in ------------------------- */

/** The situation by awareness, the first army's stance and the second's (RR 461). Where one alone is aware, it is the first. */
const SITUATIONS = Object.freeze(/** @type {Record<string, Record<string, Record<string, string>>>} */ ({
  both: { offensive: { offensive: "pitched", defensive: "pitched", evasive: "rearGuard" }, defensive: { offensive: "pitched" }, evasive: { offensive: "rearGuard" } },
  none: { offensive: { offensive: "meeting", defensive: "meeting", evasive: "skirmish" }, defensive: { offensive: "meeting" }, evasive: { offensive: "skirmish" } },
  one: { offensive: { offensive: "deepEnvelopment", defensive: "envelopment", evasive: "rearGuardEnvelopment" }, defensive: { offensive: "ambush" }, evasive: {} },
}));

/** Every situation two armies can meet in, none first. */
export const SITUATION_IDS = Object.freeze(["none", "pitched", "meeting", "rearGuard", "skirmish", "ambush", "envelopment", "deepEnvelopment", "rearGuardEnvelopment"]);
/** The ones where the unaware army is surprised, and where one army evades (RR 462, 469). */
const SURPRISING = new Set(["ambush", "envelopment", "deepEnvelopment", "rearGuardEnvelopment"]);
const EVADING = new Set(["rearGuard", "skirmish", "rearGuardEnvelopment"]);
/** The zones a surprised army cannot hold at first (RR 463). */
const BARRED = Object.freeze(/** @type {Record<string, Zone[]>} */ ({ envelopment: ["right"], rearGuardEnvelopment: ["right"], deepEnvelopment: ["left", "right"] }));

/** What the stances and the awareness of two armies make of their meeting. */
export const situationOf = (/** @type {Battle} */ { awareness, a, b }) => SITUATIONS[awareness]?.[a.stance]?.[b.stance] ?? "none";
export const surprises = (/** @type {string} */ situation) => SURPRISING.has(situation);
export const barredZones = (/** @type {string} */ situation) => BARRED[situation] ?? [];

/* ------------------------- units and their worth ------------------------- */

/** Whether a unit is still in the battle. */
export const stands = (/** @type {Unit} */ { state }) => state !== "routed" && state !== "destroyed";
const isMounted = (/** @type {Unit} */ { kind }) => kind === "cavalry" || kind === "lightCavalry" || kind === "flyer";
export const otherSide = (/** @type {SideKey} */ side) => (side === "a" ? "b" : "a");
export const unitsOf = (/** @type {Battle} */ battle, /** @type {SideKey} */ side) => battle.units.filter((unit) => unit.side === side);

/** What a commander's strategic ability adds to each unit's rating (RR 463). */
function abilityBonus(/** @type {number} */ strategic, /** @type {Figures} */ { goodAt, goodBr = 0, greatAt, greatBr = 0 }) {
  if (greatAt !== undefined && strategic >= greatAt) return greatBr;
  return goodAt !== undefined && strategic >= goodAt ? goodBr : 0;
}

/** Whether a unit is a piece of artillery or siege equipment, not troops. */
export const isPiece = (/** @type {Unit} */ { kind }) => kind === "artillery" || kind === "engine";
const isHorse = (/** @type {Unit} */ { kind }) => kind === "cavalry" || kind === "lightCavalry";

/** What a unit's rating is in an assault (RR 480): the walls shield defenders on foot, and riders outside climb dismounted. */
function assaultRating(/** @type {Unit} */ unit, /** @type {Figures} */ { wall = 0, mounted = 1 }) {
  const br = unit.br ?? 0;
  if (isPiece(unit)) return br;
  if (unit.side === "b") return isHorse(unit) ? br : br + wall;
  return isHorse(unit) && !unit.breach ? Math.ceil(br * mounted) : br;
}

/** A unit's rating as it fights, its army's ability on it; a piece with none of its own has none. */
export function worthOf(/** @type {Battle} */ battle, /** @type {Unit} */ unit, /** @type {Figures} */ figures) {
  if (isPiece(unit) && !unit.br) return 0;
  return (battle.assault ? assaultRating(unit, figures) : unit.br ?? 0) + abilityBonus(battle[unit.side].strategic, figures);
}

/** What a unit's nerve does to its rating as it attacks (RR 468). */
function nerve(/** @type {UnitState} */ state, /** @type {Figures} */ { waver = 1, rally = 0 }) {
  if (state === "wavering") return waver;
  return state === "rallied" ? 1 + rally : 1;
}

/** An army's rating: its units', rounded down (RR 462). */
export const armyRating = (/** @type {Battle} */ battle, /** @type {SideKey} */ side, /** @type {Figures} */ figures) => Math.floor(unitsOf(battle, side).reduce((sum, unit) => sum + worthOf(battle, unit, figures), 0));

/**
 * A hero's rating as a unit (RR 466), over the infantry of a regular unit.
 * @param {{count: number, ac: number, hd: number, abilities: number, infantry: number}} hero
 * @param {Figures} figures
 * @returns {number | null} null where the page's figures were not read
 */
export function heroRating({ count, ac, hd, abilities, infantry }, { heroPer, heroRound }) {
  if (!heroPer || !heroRound || infantry <= 0) return null;
  const raw = (count * (ac + 1) * hd * (hd + 1) * (1 + abilities)) / (heroPer * infantry);
  return Math.round(raw / heroRound) * heroRound;
}

/* ------------------------- a phase of a zone ------------------------- */

/** @typedef {{kind: "fight", zone: Zone, range: "artillery" | "missile" | "melee"}} FightStep `zone` is the first army's. */
/** @typedef {FightStep | {kind: "morale"} | {kind: "reinforce"}} Step */

/** A battle turn, phase by phase (RR 464-465); redeploying is done on the units between the last two. */
const STEPS = Object.freeze(/** @type {Step[]} */ ([
  ...(/** @type {const} */ (["right", "center", "left"])).flatMap((zone) => (/** @type {const} */ (["missile", "melee"])).map((range) => ({ kind: /** @type {const} */ ("fight"), zone, range }))),
  { kind: "morale" },
  { kind: "reinforce" },
]));

/** An assault turn (RR 478-479): the pieces, the bows, the walls themselves; under ground all of it is melee (RR 482). */
const ASSAULT_STEPS = Object.freeze(/** @type {Step[]} */ ([...(/** @type {const} */ (["artillery", "missile", "melee"])).map((range) => ({ kind: /** @type {const} */ ("fight"), zone: /** @type {const} */ ("center"), range })), { kind: "morale" }]));
const DUNGEON_STEPS = Object.freeze(ASSAULT_STEPS.filter((step) => step.kind !== "fight" || step.range === "melee"));
/** The phases of a battle's turn. */
export function stepsOf(/** @type {Battle} */ { assault, dungeon }) {
  if (!assault) return STEPS;
  return dungeon ? DUNGEON_STEPS : ASSAULT_STEPS;
}

const MIRROR = Object.freeze({ right: "left", center: "center", left: "right" });
/** The zone an army holds where the first army holds `zone`. */
export const zoneFor = (/** @type {SideKey} */ side, /** @type {Zone} */ zone) => /** @type {Zone} */ (side === "a" ? zone : MIRROR[zone]);
export const holding = (/** @type {Battle} */ battle, /** @type {SideKey} */ side, /** @type {string} */ zone) => unitsOf(battle, side).filter((unit) => stands(unit) && unit.zone === zone);

/**
 * What an engine does in an assault beyond its rating (RR 480), in the phase it works in: a hit, a breach opened, or a ram felled.
 * @type {Readonly<Record<string, {range: string, does: "hit" | "breach" | "fell"}>>}
 */
export const WORKS = Object.freeze({
  repeatingBallista: { range: "artillery", does: "hit" },
  ramCatcher: { range: "missile", does: "fell" },
  cauldron: { range: "melee", does: "hit" },
  ram: { range: "melee", does: "breach" },
  screw: { range: "melee", does: "breach" },
});
/** The pieces that take a hit in another's place, and the ones that pull defenders down. */
export const isShield = (/** @type {Unit} */ { engine }) => engine === "gallery" || engine === "mantlet";
export const isRam = (/** @type {Unit} */ { engine }) => engine === "ram" || engine === "screw";

/** The pieces of an army that throw for themselves in a phase of an assault. */
export const working = (/** @type {Battle} */ battle, /** @type {SideKey} */ side, /** @type {FightStep} */ { range }) => (battle.assault ? holding(battle, side, "center").filter(({ engine }) => WORKS[engine]?.range === range) : []);

/** The battle as its melee is fought, each siege hook having pulled at the best of the defenders on the walls (RR 480). */
export function hooked(/** @type {Battle} */ battle, /** @type {Figures} */ figures) {
  const hooks = holding(battle, "a", "center").filter(({ engine }) => engine === "hook").length;
  const pulled = new Set(holding(battle, "b", "center").toSorted((one, two) => worthOf(battle, two, figures) - worthOf(battle, one, figures)).slice(0, hooks).map(({ id }) => id));
  return { ...battle, units: battle.units.map((unit) => (pulled.has(unit.id) ? { ...unit, br: Math.max(0, (unit.br ?? 0) - (figures.hook ?? 0)) } : unit)) };
}

/** Whether a unit's rating is thrown in a phase. */
function throwsIn(/** @type {Battle} */ { assault }, /** @type {Unit} */ unit, /** @type {FightStep["range"]} */ range) {
  if (!assault) return unit.missile === (range === "missile");
  if (range === "artillery") return unit.kind === "artillery" && WORKS[unit.engine] === undefined;
  return range === "melee" || (unit.missile && !isPiece(unit));
}
/** Whether a unit climbs a ladder in the melee of an assault (RR 479). */
const climbs = (/** @type {Unit} */ unit) => !unit.breach && !unit.missile && unit.kind !== "flyer" && !isPiece(unit);

/** @typedef {{throws: number, led: number, climb: number, target: number | null, parts: Part[], br: number, broken: boolean}} Volley One army's throws in a phase: `led` of them by units an officer leads, `climb` by units on ladders. */

/**
 * What one army throws in a phase (RR 464-465).
 * @param {Battle} battle
 * @param {SideKey} side
 * @param {FightStep} step
 * @param {BattleTables} tables
 * @returns {Volley}
 */
export function volleyOf(battle, side, { zone, range }, { attack, figures }) {
  const foe = otherSide(side);
  const firing = holding(battle, side, zoneFor(side, zone)).filter((unit) => throwsIn(battle, unit, range));
  const rating = (/** @type {Unit[]} */ units) => units.reduce((sum, unit) => sum + worthOf(battle, unit, figures) * nerve(unit.state, figures), 0);
  const engines = rating(firing.filter(({ kind }) => kind === "engine"));
  const troops = rating(firing) - engines;
  const br = troops + (battle.assault ? Math.min(engines, troops) : engines);
  const first = battle.turn === 1;
  const throws = first && battle[side].surprised ? 0 : Math.floor(br);
  const broken = holding(battle, foe, zoneFor(foe, zone)).length === 0;
  const row = (/** @type {string} */ id) => attack.find((one) => one.id === id)?.value ?? 0;
  const parts = [
    { id: "broken", value: broken ? row("broken") : 0 },
    { id: "surprised", value: first && battle[foe].surprised ? row("surprised") : 0 },
    { id: "ground", value: battle[foe].ground ? row("ground") : 0 },
    { id: "defending", value: battle.assault && side === "b" && !broken ? row("defending") : 0 },
    { id: "situational", value: battle[side].attack },
  ].filter(({ value }) => value !== 0);
  const climbing = battle.assault && side === "a" && range === "melee" && !broken ? Math.ceil(rating(firing.filter(climbs))) : 0;
  return { br, throws, climb: Math.min(throws, climbing), led: Math.min(throws, Math.floor(rating(firing.filter(({ led }) => led)))), target: figures[range] ?? null, parts, broken };
}

/**
 * The units hits may fall on: the zone's own, or past a broken one the next (RR 465).
 * @param {Battle} battle
 * @param {SideKey} side the army that is hit
 * @param {Zone} zone the first army's zone
 */
export function exposed(battle, side, zone) {
  const own = zoneFor(side, zone);
  const here = holding(battle, side, own);
  if (here.length > 0) return here;
  if (own !== "center") return holding(battle, side, "center");
  const flanks = [...holding(battle, side, "right"), ...holding(battle, side, "left")];
  return flanks.length > 0 ? flanks : holding(battle, side, "reserve");
}

/** Ratings are reckoned in quarters, since a loose unit's share can be a part of a point. */
const QUARTERS = 4;

/**
 * The fewest points of rating that cover the hits, a loose unit withdrawing for its share of them (RR 465).
 * @param {{unit: Unit, worth: number}[]} candidates
 * @param {number} hits
 * @param {{loose?: number, held?: boolean}} how `held` where nobody may withdraw
 * @returns {{destroyed: Unit[], withdrawn: Unit[]}}
 */
export function takeHits(candidates, hits, { loose = 1, held = false }) {
  const flees = (/** @type {Unit} */ unit) => !held && unit.loose && unit.zone !== "reserve";
  const list = candidates.map(({ unit, worth }) => ({ unit, cost: Math.max(1, Math.round(worth * (flees(unit) ? loose : 1) * QUARTERS)) }));
  /** @type {Map<number, {picked: Unit[], lost: number}>} */
  let sums = new Map([[0, { picked: [], lost: 0 }]]);
  for (const { unit, cost } of list) {
    const next = new Map(sums);
    for (const [sum, { picked, lost }] of sums) {
      const to = { picked: [...picked, unit], lost: lost + (flees(unit) ? 0 : 1) };
      const other = next.get(sum + cost);
      if (!other || to.lost < other.lost) next.set(sum + cost, to);
    }
    sums = next;
  }
  const need = hits * QUARTERS;
  const enough = [...sums.keys()].filter((sum) => sum >= need);
  const best = enough.length > 0 ? Math.min(...enough) : Math.max(...sums.keys());
  const picked = sums.get(best)?.picked ?? [];
  return { destroyed: picked.filter((unit) => !flees(unit)), withdrawn: picked.filter(flees) };
}

/**
 * The battle once hits have fallen: the destroyed gone, the withdrawn disordered in the reserve.
 * @param {Battle} battle
 * @param {{destroyed: Unit[], withdrawn: Unit[]}} taken
 * @returns {Battle}
 */
export function strike(battle, { destroyed, withdrawn }) {
  const gone = new Set(destroyed.map(({ id }) => id));
  const back = new Set(withdrawn.map(({ id }) => id));
  const fresh = (/** @type {SideKey} */ side) => battle[side].fresh + [...destroyed, ...withdrawn].filter((unit) => unit.side === side).length;
  const units = battle.units.map((unit) => {
    if (gone.has(unit.id)) return { ...unit, state: /** @type {const} */ ("destroyed") };
    return back.has(unit.id) ? { ...unit, state: /** @type {const} */ ("disordered"), zone: "reserve" } : unit;
  });
  return { ...battle, a: { ...battle.a, fresh: fresh("a") }, b: { ...battle.b, fresh: fresh("b") }, units };
}

/**
 * The battle at the next phase that has anything to throw: one nobody can throw in is passed over, and past the last a new turn begins.
 * @param {Battle} battle
 * @param {BattleTables} tables
 * @returns {Battle}
 */
export function upcoming(battle, tables) {
  const idle = (/** @type {Step} */ step) => {
    if (step.kind === "reinforce") return battle.units.every((unit) => !stands(unit) || unit.zone !== "off");
    return step.kind === "fight" && SIDES.every((side) => volleyOf(battle, side, step, tables).throws === 0 && working(battle, side, step).length === 0);
  };
  const at = stepsOf(battle).findIndex((step, i) => i >= battle.step && !idle(step));
  if (at !== -1) return { ...battle, step: at };
  return upcoming({ ...battle, turn: battle.turn + 1, step: 0, a: { ...battle.a, fresh: 0 }, b: { ...battle.b, fresh: 0 } }, tables);
}

/* ------------------------- morale ------------------------- */

/** The units whose loss an army feels: a piece with no rating is only a tool. */
export const ranks = (/** @type {Battle} */ battle, /** @type {SideKey} */ side) => unitsOf(battle, side).filter((unit) => !isPiece(unit) || Boolean(unit.br));
const fallen = (/** @type {Battle} */ battle, /** @type {SideKey} */ side) => ranks(battle, side).filter((unit) => !stands(unit)).length;

/**
 * Whether an army must throw for its nerve, and the figures that say so (RR 467).
 * @param {Battle} battle
 * @param {SideKey} side
 * @param {Figures} figures
 */
export function breaking(battle, side, { breakShare }) {
  const start = ranks(battle, side).length;
  const gone = fallen(battle, side) + ranks(battle, side).filter(({ state }) => state === "disordered").length;
  const point = breakShare === undefined ? null : Math.ceil(start * breakShare - Number.EPSILON);
  return { start, gone, point, breaks: point !== null && start > 0 && battle[side].fresh > 0 && gone >= point };
}

/**
 * The modifiers of one unit's morale throw, its army's first (RR 468).
 * @param {Battle} battle
 * @param {Unit} unit
 * @param {BattleTables} tables
 * @returns {Part[]}
 */
export function moraleParts(battle, unit, { moraleModifiers }) {
  const side = battle[unit.side];
  const row = (/** @type {string} */ id) => moraleModifiers.find((one) => one.id === id);
  const value = (/** @type {string} */ id) => row(id)?.value ?? 0;
  const lost = fallen(battle, unit.side);
  const theirs = fallen(battle, otherSide(unit.side));
  const share = lost / Math.max(1, ranks(battle, unit.side).length);
  const past = (/** @type {string} */ id) => share >= (row(id)?.share ?? Number.POSITIVE_INFINITY) - Number.EPSILON;
  const empty = (/** @type {string} */ zone) => holding(battle, unit.side, zone).length === 0;
  const next = unit.zone === "center" ? empty("left") || empty("right") : (unit.zone === "left" || unit.zone === "right") && empty("center");
  const heavy = past("lostMost");
  return [
    { id: "own", value: unit.morale },
    { id: "leader", value: side.leader ? Math.ceil(side.morale * (row("leader")?.share ?? 0)) : 0 },
    { id: "lostSome", value: !heavy && past("lostSome") ? value("lostSome") : 0 },
    { id: "lostMost", value: heavy ? value("lostMost") : 0 },
    { id: "destroyedMore", value: theirs > lost ? value("destroyedMore") : 0 },
    { id: "lostMore", value: lost > theirs ? value("lostMore") : 0 },
    { id: "trapped", value: side.trapped ? value("trapped") : 0 },
    { id: "homeland", value: side.homeland },
    { id: "officer", value: unit.officer ?? 0 },
    { id: "shaken", value: unit.state === "wavering" || unit.state === "disordered" ? value("shaken") : 0 },
    { id: "gap", value: next && !battle.assault ? value("gap") : 0 },
  ].filter((part) => part.value !== 0);
}

/** The result a morale throw comes to. */
export const moraleResult = (/** @type {number} */ total, /** @type {BattleTables["moraleBands"]} */ bands) => bands.find(({ min, max }) => (min === null || total >= min) && (max === null || total <= max))?.id ?? "stand";

/**
 * What a morale result makes of a unit (RR 468).
 * @param {Unit} unit
 * @param {string} result
 * @returns {Partial<Unit>}
 */
export function afterMorale(unit, result) {
  if (result === "rout") return { state: "routed" };
  if (result === "flee") return { state: "disordered", zone: "reserve" };
  if (result === "rally") return { state: "rallied" };
  return result === "waver" && unit.state !== "disordered" ? { state: "wavering" } : {};
}

/* ------------------------- the end of it ------------------------- */

/** The army with nothing left in the battle, blank while both have. */
export const beaten = (/** @type {Battle} */ battle) => SIDES.find((side) => ranks(battle, side).length > 0 && ranks(battle, side).every((unit) => !stands(unit))) ?? "";
/** How many battle turns have been fought. */
const turnsFought = (/** @type {Battle} */ { turn, step }) => (step > 0 ? turn : turn - 1);

const PURSUES = Object.freeze({ lightCavalry: "swift", flyer: "swift", cavalry: "cavalry", lightInfantry: "lightInfantry", infantry: "infantry", artillery: "", engine: "" });

/**
 * Who may pursue the beaten army, what each needs, and who picks what is run down (RR 469).
 * @param {Battle} battle
 * @param {SideKey} loser
 * @param {BattleTables} tables
 * @returns {{throwers: {unit: Unit, target: number}[], parts: Part[], victorPicks: boolean}}
 */
export function pursuitOf(battle, loser, { pursuit, figures }) {
  const bare = unitsOf(battle, loser).every((unit) => !stands(unit) || !isMounted(unit));
  const throwers = unitsOf(battle, otherSide(loser)).filter((unit) => stands(unit) && (bare || isMounted(unit))).flatMap((unit) => {
    const target = pursuit.find(({ id }) => id === PURSUES[unit.kind])?.target ?? null;
    return target === null ? [] : [{ unit, target }];
  });
  const parts = [
    { id: "unscreened", value: bare ? figures.unscreened ?? 0 : 0 },
    { id: "evading", value: EVADING.has(battle.situation) ? 0 - (figures.perTurn ?? 0) * turnsFought(battle) : 0 },
  ].filter(({ value }) => value !== 0);
  return { throwers, parts, victorPicks: bare };
}

/** The units run down: the victor picks the best of them, the beaten general the least (RR 469). */
export const runDown = (/** @type {Unit[]} */ units, /** @type {number} */ count, /** @type {boolean} */ victorPicks) => units.toSorted((one, two) => (victorPicks ? -1 : 1) * ((one.br ?? 0) - (two.br ?? 0))).slice(0, count);

/**
 * How many stand in each unit a body of troops makes: as few units as its size allows, filled evenly (RR 435).
 * @param {number} troops
 * @param {number | null} most null where the size was not read: one unit
 * @returns {number[]}
 */
export function unitSizes(troops, most) {
  const units = most ? Math.ceil(troops / most) : 1;
  return Array.from({ length: units }, (_, i) => Math.floor(troops / units) + (i < troops % units ? 1 : 0));
}

/**
 * How many calamities a unit's battle was to its loyalty (RR 429): one for routing, one for the share it lost, dead or hurt. One read without the share counts none for it.
 * @param {{unit: Unit, dead: number, back: number, deserted: number, prisoners: number}} toll
 * @param {Figures} figures
 */
export function calamitiesOf({ unit, dead, back, deserted, prisoners }, { calamityLost }) {
  const lost = dead + back + deserted + prisoners;
  return (unit.state === "routed" ? 1 : 0) + (calamityLost !== undefined && lost > 0 && lost * PERCENT >= (unit.troops ?? 0) * calamityLost ? 1 : 0);
}

/** @typedef {{unit: Unit, dead: number, back: number, deserted: number, prisoners: number, left: number}} Toll What became of one unit's troops. */

const part = (/** @type {number} */ of, /** @type {number | undefined} */ percent) => Math.ceil((of * (percent ?? 0)) / PERCENT);

/**
 * What became of a destroyed or routed unit's troops (RR 470).
 * @param {Unit} unit
 * @param {boolean} won
 * @param {Figures} figures
 * @returns {Toll}
 */
export function tollOf(unit, won, figures) {
  const troops = unit.troops ?? 0;
  if (stands(unit)) return { unit, dead: 0, back: 0, deserted: 0, prisoners: 0, left: troops };
  if (unit.state === "destroyed") {
    const dead = part(troops, figures.destroyedDead);
    const hurt = troops - dead;
    return { unit, dead, back: won ? hurt : 0, deserted: 0, prisoners: won ? 0 : hurt, left: won ? hurt : 0 };
  }
  const dead = part(troops, figures.routedDead);
  const hurt = Math.min(troops - dead, part(troops, figures.routedHurt));
  const lost = part(hurt, won ? figures.deserted : figures.taken);
  if (won) return { unit, dead, back: hurt - lost, deserted: lost, prisoners: 0, left: troops - dead - lost };
  return { unit, dead, back: 0, deserted: hurt - lost, prisoners: lost, left: troops - dead - hurt };
}

/**
 * What the victor gains (RR 471): wages of the units beaten, prisoners, and what commanders and troops learn.
 * @param {Battle} battle
 * @param {SideKey} loser
 * @param {Toll[]} tolls
 * @param {Figures} figures
 */
export function spoilsOf(battle, loser, tolls, figures) {
  const down = (/** @type {SideKey} */ side) => tolls.filter(({ unit }) => unit.side === side && !stands(unit)).map(({ unit }) => unit);
  const sum = (/** @type {Unit[]} */ units, /** @type {"wage" | "xp"} */ key) => units.reduce((total, unit) => total + (unit.troops ?? 0) * (unit[key] ?? 0), 0);
  const victor = otherSide(loser);
  const prisoners = tolls.reduce((total, toll) => total + toll.prisoners, 0);
  const wages = sum(down(loser), "wage") * (figures.wageMonths ?? 0);
  const ransom = prisoners * (figures.prisonerGp ?? 0);
  const command = Math.max(0, sum(down(loser), "xp") - sum(down(victor), "xp"));
  const leader = Math.floor((command * (figures.leaderShare ?? 0)) / PERCENT);
  const ours = armyRating(battle, victor, figures);
  return { prisoners, wages, ransom, total: wages + ransom, leader, commanders: command - leader, troop: ours > 0 ? Math.round(((figures.troopXp ?? 0) * armyRating(battle, loser, figures)) / ours) : 0 };
}

/**
 * How many of a unit's troops a stake of its rating is worth (RR 466).
 */
export const foesFor = (/** @type {Unit} */ { troops, br }, /** @type {number} */ stake) => (br ? Math.max(1, Math.round(((troops ?? 0) * Math.min(stake, br)) / br)) : 0);
