// @ts-check
/* global ChatMessage, Roll, foundry */
/**
 * A battle fought at a place, one phase to a press (RR 461-471): the throws of a
 * zone, the nerve of a breaking army, its reinforcements, then the pursuit, the
 * casualties and the spoils. Each press writes the units it changed and posts
 * what it stood on; whom the hits fall on is the module's suggestion and stays a
 * field of the unit. The reckoning is `battle-logic.mjs`.
 */
import { gpText } from "../lib/figure-text.mjs";
import { signed } from "../lib/frame-model.mjs";
import { inTurn } from "../lib/record-delete.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import * as services from "../lib/services.mjs";
import { optTable } from "../lib/tables.mjs";
import { makeLoc } from "../lib/util.mjs";
import { SIDES, TERRAINS, WORKS, afterMorale, beaten, breaking, exposed, foesFor, holding, hooked, isRam, isShield, moraleParts, moraleResult, otherSide, pursuitOf, ranks, runDown, situationOf, spoilsOf, stands, stepsOf, strike, surprises, takeHits, tollOf, unitsOf, upcoming, volleyOf, working, worthOf, zoneFor } from "./battle-logic.mjs";
import { formationSets } from "./rules.mjs";
import { ARTILLERY, engineUnits } from "./siege-logic.mjs";

/** @typedef {import("./battle-logic.mjs").Battle} Battle */
/** @typedef {import("./battle-logic.mjs").BattleTables} BattleTables */
/** @typedef {import("./battle-logic.mjs").FightStep} FightStep */
/** @typedef {import("./battle-logic.mjs").Part} Part */
/** @typedef {import("./battle-logic.mjs").SideKey} SideKey */
/** @typedef {import("./battle-logic.mjs").Unit} Unit */
/** @typedef {import("../lib/roll-card.mjs").RollCardRow} RollCardRow */
/** @typedef {Roll.Evaluated<Roll<Record<string, unknown>>>} Rolled */
/** @typedef {Actor.Stored & {system: {battles: Battle[]}}} Place */
/** @typedef {{foray?: number, throws?: number | null, target?: number | null, modifier?: number | null}} SideSaid What a hand says of one army's throws this once. */
/** @typedef {Partial<Record<SideKey, SideSaid & {anyway?: boolean}>>} Said */

export const BATTLE_PREFIX = "ACKS-FORMATION.battle";
const loc = makeLoc(BATTLE_PREFIX);

/** The tables a battle is fought by, loaded as a press begins. */
export const battleSet = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (formationSets["battles"]);

/** The faces of the die an attack throw is made with. */
const D20 = 20;

const rowsAt = (/** @type {string} */ id, /** @type {"battles" | "sieges"} */ doc = "battles") => /** @type {{rows?: unknown[]} | null} */ (optTable(doc, id))?.rows ?? [];

/**
 * The tables a battle is fought by; an assault takes the throws and modifiers of its own page over a battle's.
 * @param {{assault: boolean}} [battle]
 * @returns {BattleTables}
 */
export function battleTables({ assault } = { assault: false }) {
  const plain = /** @type {BattleTables} */ (/** @type {unknown} */ ({ ...Object.fromEntries(["attack", "moraleBands", "moraleModifiers", "pursuit"].map((id) => [id, rowsAt(id)])), figures: optTable("battles", "figures") ?? {} }));
  if (!assault) return plain;
  const { artillery, missile, melee, wall, mounted, hook, repeats, through, climbing, defending } = /** @type {import("./siege-logic.mjs").SiegeFigures} */ (optTable("sieges", "figures") ?? {});
  const own = Object.entries({ broken: through, climbing, defending }).map(([id, value]) => ({ id, name: "", value: value ?? null }));
  const figures = Object.fromEntries(Object.entries({ artillery, missile, melee, wall, mounted, hook, repeats }).filter(([, value]) => value !== undefined));
  return { ...plain, attack: [...plain.attack.filter(({ id }) => id !== "broken"), ...own], figures: { ...plain.figures, ...figures } };
}
/** What each kind of troops is worth in each people's army. */
export const ratingRows = () => /** @type {(Record<string, number | null | undefined> & {id: string})[]} */ (rowsAt("ratings"));
/** What staking a rating in a foray is called on the page. */
export const stakeRows = () => /** @type {{br: number, name: string}[]} */ (rowsAt("stakes"));
/** How far off a foray starts on the battle's ground, in each phase that has a distance. */
const distanceOf = (/** @type {Battle} */ { terrain, assault }) => /** @type {(Record<string, string | number> & {id: string})[]} */ (rowsAt("distances", assault ? "sieges" : "battles")).find(({ id }) => id === terrain);

/** Whether the pages a battle is fought by are read, an assault's own among them. */
export const canFight = (/** @type {{assault: boolean}} */ battle = { assault: false }) => battleTables(battle).figures[battle.assault ? "artillery" : "missile"] !== undefined;

/**
 * The engines of an army as the units an assault counts them in, standing at the walls (RR 480).
 * @param {import("./siege-logic.mjs").EngineRow[]} engines
 */
export const pieceUnits = (engines) => engineUnits(engines, /** @type {import("./siege-logic.mjs").EngineWorth[]} */ (rowsAt("engines", "sieges"))).map(({ side, engine, name, size, br }) => ({
  id: foundry.utils.randomID(), side, engine, name: size > 1 ? `${name} × ${size}` : name, br, zone: "center", kind: /** @type {"artillery" | "engine"} */ (ARTILLERY.includes(engine) ? "artillery" : "engine"),
}));

/* ------------------------- the record ------------------------- */

const plainBattles = (/** @type {Place} */ place) => /** @type {{battles: Battle[]}} */ (/** @type {unknown} */ (/** @type {{toObject: () => object}} */ (/** @type {unknown} */ (place.system)).toObject())).battles;

/**
 * Write the place's battles, each write in its turn, so it changes what the one before it left.
 * @param {Place} place
 * @param {(battles: Battle[]) => Partial<Battle>[]} change
 */
export const writeBattles = (place, change) => inTurn(place, async () => {
  await place.update(/** @type {never} */ ({ "system.battles": change(plainBattles(place)) }));
});

/**
 * Write one battle as a function of what it holds.
 * @param {Place} place
 * @param {string} id
 * @param {(battle: Battle) => Partial<Battle>} change
 */
export const writeBattle = (place, id, change) => writeBattles(place, (all) => all.map((battle) => (battle.id === id ? { ...battle, ...change(battle) } : battle)));

/* ------------------------- cards ------------------------- */

export const sideName = (/** @type {Battle} */ battle, /** @type {SideKey} */ side) => battle[side].name || loc(`side.${side}`);
export const titleOf = (/** @type {Battle} */ battle) => battle.name || loc("one");
const unitName = (/** @type {Unit} */ unit) => unit.name || loc(`kind.${unit.kind}`);
export const partsText = (/** @type {Part[]} */ parts) => parts.map(({ id, value }) => `${loc(`part.${id}`)} ${signed(value)}`).join(", ");
const totalOf = (/** @type {Part[]} */ parts) => parts.reduce((sum, { value }) => sum + value, 0);

/** What a phase is called: its zone as each army holds it, or what it settles. */
export function stepText(/** @type {Battle} */ battle, /** @type {number} */ at) {
  const step = stepsOf(battle)[at];
  if (step?.kind !== "fight") return loc(`step.${step?.kind ?? "morale"}`);
  if (battle.assault || step.range === "artillery") return loc(`step.${step.range}Walls`);
  return loc(`step.${step.range}`, { a: loc(`zone.${step.zone}`), b: loc(`zone.${zoneFor("b", step.zone)}`) });
}

/**
 * @param {Place} place
 * @param {Battle} battle
 * @param {{title: string, note?: string, sections: {title?: string, rows: RollCardRow[]}[], lines?: string[]}} card
 * @param {Rolled[]} rolls
 */
async function postCard(place, battle, { title, note = "", sections, lines = [] }, rolls) {
  const filled = sections.filter(({ rows }) => rows.length > 0);
  const content = renderRollCard({ title, subtitle: titleOf(battle), note, sections: filled, lines: lines.filter(Boolean), ...(filled.length > 0 ? {} : { empty: loc("card.nobody") }) });
  await postToJudges(/** @type {never} */ ({ content, speaker: ChatMessage.getSpeaker({ actor: place }), rolls }));
}

/**
 * @param {string} formula
 * @param {Rolled[]} rolls
 */
async function throwDice(formula, rolls) {
  const roll = await new Roll(formula).evaluate();
  rolls.push(roll);
  return { total: roll.total, faces: roll.dice.flatMap((die) => die.results.map(({ result }) => result)) };
}

/** Who fell and who withdrew, a row each. */
const takenRows = (/** @type {{destroyed: Unit[], withdrawn: Unit[]}} */ { destroyed, withdrawn }) => [
  ...destroyed.map((unit) => ({ name: unitName(unit), total: unit.br ?? "—", outcome: loc("state.destroyed"), emphasis: /** @type {const} */ ("failure") })),
  ...withdrawn.map((unit) => ({ name: unitName(unit), total: unit.br ?? "—", outcome: loc("card.withdraws"), emphasis: /** @type {const} */ ("neutral") })),
];

/* ------------------------- a phase ------------------------- */

/**
 * What one army throws in the phase that is due, for the press and its board.
 * @param {Battle} battle
 * @param {SideKey} side
 * @param {FightStep} step
 */
export function volleyNow(battle, side, step) {
  const volley = volleyOf(battle, side, step, battleTables(battle));
  return { ...volley, modifier: totalOf(volley.parts) };
}

/**
 * One army's throws: a die for each point of its rating, a unit an officer leads throwing better.
 * @param {Battle} battle
 * @param {SideKey} side
 * @param {{step: FightStep, said: SideSaid, rolls: Rolled[]}} how
 * @returns {Promise<{hits: number, row: RollCardRow | null}>}
 */
async function throwVolley(battle, side, { step, said, rolls }) {
  const now = volleyNow(battle, side, step);
  const throws = Math.max(0, Math.floor(said.throws ?? now.throws));
  const target = said.target ?? now.target;
  if (throws === 0 || target === null) return { hits: 0, row: null };
  const modifier = said.modifier ?? now.modifier;
  const row = (/** @type {string} */ id) => battleTables(battle).attack.find((one) => one.id === id)?.value ?? 0;
  const [better, worse] = [row("led"), row("climbing")];
  const led = Math.min(now.led, throws);
  const climb = Math.min(now.climb, throws);
  const { faces } = await throwDice(`${throws}d${D20}`, rolls);
  const hits = faces.filter((face, i) => face !== 1 && (face === D20 || face + modifier + (i < led ? better : 0) + (i >= throws - climb ? worse : 0) >= target)).length;
  const typed = modifier === now.modifier ? partsText(now.parts) : loc("card.typed", { n: signed(modifier) });
  const detail = [loc("card.throws", { br: String(now.br), throws: String(throws) }), typed, led > 0 && better !== 0 ? loc("card.led", { n: String(led), value: signed(better) }) : "", climb > 0 && worse !== 0 ? loc("card.climb", { n: String(climb), value: signed(worse) }) : ""].filter(Boolean).join(", ");
  return { hits, row: { name: sideName(battle, side), detail, trace: faces.join(", "), total: hits, target, outcome: loc("card.hits"), emphasis: hits > 0 ? "success" : "muted" } };
}

/**
 * Units one army loses to so many points of rating, as the least that cover them.
 * @param {Battle} battle
 * @param {Unit[]} units
 * @param {number} points
 * @param {boolean} held whether a loose unit must stand
 */
function lose(battle, units, points, held) {
  const { figures } = battleTables(battle);
  if (points <= 0) return { destroyed: [], withdrawn: [] };
  return takeHits(units.map((unit) => ({ unit, worth: worthOf(battle, unit, figures) })), points, { ...(figures.loose === undefined ? {} : { loose: figures.loose }), held });
}

/** @typedef {{hits: number, breaches: number, felled: number, spent: Set<string>, rows: RollCardRow[]}} Worked What an army's pieces did with their own throws; `spent` broke down. */

/**
 * The throws an army's pieces make for themselves in an assault (RR 480).
 * @param {Battle} battle
 * @param {SideKey} side
 * @param {{step: FightStep, said: SideSaid, rolls: Rolled[]}} how
 * @returns {Promise<Worked>}
 */
async function throwWorks(battle, side, { step, said, rolls }) {
  const { figures } = battleTables(battle);
  const now = volleyNow(battle, side, step);
  const target = said.target ?? now.target;
  /** @type {Worked} */
  const worked = { hits: 0, breaches: 0, felled: 0, spent: new Set(), rows: [] };
  if (target === null) return worked;
  const modifier = said.modifier ?? now.modifier;
  for (const unit of working(battle, side, step)) {
    const does = WORKS[unit.engine]?.does ?? "hit";
    const many = unit.engine === "repeatingBallista" ? figures.repeats ?? 1 : 1;
    const { faces } = await throwDice(`${many}d${D20}`, rolls);
    const good = faces.filter((face) => face !== 1 && (face === D20 || face + modifier >= target)).length;
    const broke = unit.engine === "repeatingBallista" && faces.includes(1);
    if (broke) worked.spent.add(unit.id);
    worked[/** @type {const} */ ({ hit: "hits", breach: "breaches", fell: "felled" })[does]] += good;
    worked.rows.push({ name: unitName(unit), detail: [partsText(now.parts), broke ? loc("card.breaksDown") : ""].filter(Boolean).join(". "), trace: faces.join(", "), total: good, target, outcome: loc(`card.${does}s`), emphasis: good > 0 ? "success" : "muted" });
  }
  return worked;
}

/**
 * The hits a phase deals an army, once its galleries and mantlets have taken theirs, a ram felled among them.
 * @param {Battle} battle
 * @param {SideKey} side
 * @param {{hits: number, felled: number, held: boolean, zone: FightStep["zone"]}} dealt
 */
function suffer(battle, side, { hits, felled, held, zone }) {
  const near = battle.assault ? holding(battle, side, "center") : [];
  const shields = near.filter(isShield).slice(0, hits);
  const rams = near.filter(isRam).slice(0, felled);
  const lost = new Set([...shields, ...rams].map(({ id }) => id));
  const taken = lose(battle, exposed(battle, side, zone).filter(({ id }) => !lost.has(id)).filter((unit) => !battle.assault || worthOf(battle, unit, battleTables(battle).figures) > 0), hits - shields.length, held);
  return { ...taken, destroyed: [...shields, ...rams, ...taken.destroyed] };
}

/** What each army's pieces did, as their own part of the card, and whom they left out of it. */
const outOfIt = (/** @type {Battle} */ battle, /** @type {Set<string>} */ spent) => ({ ...battle, units: battle.units.map((unit) => (spent.has(unit.id) ? { ...unit, zone: "off" } : unit)) });

/**
 * Fight a zone's phase: what the heroes' forays cost, both armies' throws at once, and who falls.
 * @param {Place} place
 * @param {Battle} due
 * @param {FightStep} step
 * @param {Said} said
 */
async function fightPhase(place, due, step, said) {
  /** @type {Rolled[]} */
  const rolls = [];
  /** @type {{title: string, rows: RollCardRow[]}[]} */
  const losses = [];
  let battle = due.assault && step.range === "melee" ? hooked(due, battleTables(due).figures) : due;
  for (const side of SIDES) {
    const taken = lose(battle, exposed(battle, side, step.zone), said[side]?.foray ?? 0, true);
    battle = strike(battle, taken);
    losses.push({ title: loc("card.foray", { name: sideName(battle, side) }), rows: takenRows(taken) });
  }
  const [a, b] = [await throwVolley(battle, "a", { step, said: said.a ?? {}, rolls }), await throwVolley(battle, "b", { step, said: said.b ?? {}, rolls })];
  const pieces = { a: await throwWorks(battle, "a", { step, said: said.a ?? {}, rolls }), b: await throwWorks(battle, "b", { step, said: said.b ?? {}, rolls }) };
  const hits = { a: b.hits + pieces.b.hits, b: a.hits + pieces.a.hits };
  let after = { ...battle, breaches: battle.breaches + pieces.a.breaches };
  for (const side of SIDES) {
    const taken = suffer(battle, side, { hits: hits[side], felled: pieces[otherSide(side)].felled, held: battle.assault && step.range === "melee", zone: step.zone });
    after = strike(after, taken);
    losses.push({ title: loc("card.loses", { name: sideName(battle, side) }), rows: takenRows(taken) });
  }
  // A hook pulls at a rating for its phase alone.
  const own = new Map(due.units.map((unit) => [unit.id, unit.br]));
  after = outOfIt({ ...after, units: after.units.map((unit) => ({ ...unit, br: own.get(unit.id) ?? unit.br })) }, new Set([...pieces.a.spent, ...pieces.b.spent]));
  await finish(place, after);
  await postCard(place, battle, {
    title: stepText(battle, battle.step),
    note: loc("card.turn", { n: String(battle.turn) }),
    sections: [{ rows: [a.row, b.row].filter((row) => row !== null) }, { title: loc("card.pieces"), rows: [...pieces.a.rows, ...pieces.b.rows] }, ...losses],
    lines: [endLine(after), loc(battle.assault ? "card.citeAssault" : "card.citeFight")],
  }, rolls);
}

const endLine = (/** @type {Battle} */ battle) => {
  const side = beaten(battle);
  return side ? loc("card.beaten", { name: sideName(battle, side) }) : "";
};

/** Write the phase's end: the next is due, and an army with nothing left has lost. */
function finish(/** @type {Place} */ place, /** @type {Battle} */ after) {
  const loser = beaten(after);
  return writeBattle(place, after.id, () => ({
    turn: after.turn, step: after.step + 1, breaches: after.breaches, a: after.a, b: after.b, units: after.units, ...(loser ? { loser, stage: after.assault ? "aftermath" : "pursuit" } : {}),
  }));
}

/* ------------------------- morale ------------------------- */

const TONES = Object.freeze(/** @type {Record<string, "success" | "failure" | "neutral" | "muted">} */ ({ rout: "failure", flee: "failure", waver: "neutral", stand: "muted", rally: "success" }));

/**
 * Each unit of a breaking army throws in its turn, the one before it counted.
 * @param {Battle} start
 * @param {SideKey} side
 * @param {{modifier: number | null, rolls: Rolled[]}} how `modifier` is what a hand sets for the whole army's own
 */
async function throwNerve(start, side, { modifier, rolls }) {
  const tables = battleTables();
  let battle = start;
  /** @type {RollCardRow[]} */
  const rows = [];
  for (const { id } of ranks(start, side).filter(stands)) {
    const unit = battle.units.find((one) => one.id === id);
    if (!unit) continue;
    const parts = moraleParts(modifier === null ? battle : { ...battle, [side]: { ...battle[side], homeland: modifier } }, unit, tables);
    const { total, faces } = await throwDice("2d6", rolls);
    const sum = total + totalOf(parts);
    const result = moraleResult(sum, tables.moraleBands);
    battle = { ...battle, units: battle.units.map((one) => (one.id === id ? { ...one, ...afterMorale(one, result) } : one)) };
    rows.push({ name: unitName(unit), detail: partsText(parts), trace: faces.join(" + "), total: sum, outcome: loc(`result.${result}`), emphasis: TONES[result] ?? "neutral" });
  }
  return { battle, rows };
}

/**
 * The morale phase: last turn's rallied steady, then each army past its break point throws.
 * @param {Place} place
 * @param {Battle} due
 * @param {Said} said
 */
async function moralePhase(place, due, said) {
  /** @type {Rolled[]} */
  const rolls = [];
  let battle = { ...due, units: due.units.map((unit) => (unit.state === "rallied" ? { ...unit, state: /** @type {const} */ ("steady") } : unit)) };
  const sections = [];
  const lines = [];
  for (const side of SIDES) {
    const { start, gone, point, breaks } = breaking(battle, side, battleTables().figures);
    const goes = breaks || said[side]?.anyway === true;
    lines.push(loc(goes ? "card.breaks" : "card.holds", { name: sideName(battle, side), gone: String(gone), start: String(start), point: point === null ? "—" : String(point) }));
    if (!goes) continue;
    const { battle: after, rows } = await throwNerve(battle, side, { modifier: said[side]?.modifier ?? null, rolls });
    battle = after;
    sections.push({ title: sideName(battle, side), rows });
  }
  await finish(place, battle);
  await postCard(place, battle, { title: loc("step.morale"), note: loc("card.turn", { n: String(battle.turn) }), sections, lines: [...lines, endLine(battle), loc("card.citeMorale")] }, rolls);
}

/* ------------------------- reinforcements ------------------------- */

/** What an army's throw for reinforcements needs and has. */
export function reliefNow(/** @type {Battle} */ battle, /** @type {SideKey} */ side) {
  const ground = /** @type {Record<string, "open" | "broken" | "close">} */ (TERRAINS)[battle.terrain] ?? "open";
  return { target: battleTables().figures[ground] ?? null, modifier: battle[side].strategic + battle[side].relief, waiting: unitsOf(battle, side).filter((unit) => stands(unit) && unit.zone === "off") };
}

/**
 * The reinforcement phase: each army with units off the field throws to bring one up, the lesser strategist first.
 * @param {Place} place
 * @param {Battle} due
 * @param {Said} said
 */
async function reinforcePhase(place, due, said) {
  /** @type {Rolled[]} */
  const rolls = [];
  let battle = due;
  /** @type {RollCardRow[]} */
  const rows = [];
  for (const side of due.a.strategic < due.b.strategic ? SIDES : SIDES.toReversed()) {
    const now = reliefNow(battle, side);
    const [first] = now.waiting;
    const target = said[side]?.target ?? now.target;
    const modifier = said[side]?.modifier ?? now.modifier;
    if (!first || target === null) continue;
    const { total } = await throwDice(`1d${D20}`, rolls);
    const comes = total !== 1 && (total === D20 || total + modifier >= target);
    if (comes) battle = { ...battle, units: battle.units.map((unit) => (unit.id === first.id ? { ...unit, zone: "reserve" } : unit)) };
    rows.push({ name: sideName(battle, side), detail: loc("card.strategic", { n: signed(modifier) }), trace: String(total), total: total + modifier, target, outcome: comes ? loc("card.arrives", { name: unitName(first) }) : loc("card.late"), emphasis: comes ? "success" : "failure" });
  }
  await finish(place, battle);
  await postCard(place, battle, { title: loc("step.reinforce"), note: loc("card.turn", { n: String(battle.turn) }), sections: [{ rows }], lines: [loc("card.citeReinforce")] }, rolls);
}

/**
 * Fight the phase that is due.
 * @param {Place} place
 * @param {Battle} battle
 * @param {Said} [said]
 * @returns {Promise<boolean>} false where the pages are not read
 */
export async function fightOn(place, battle, said = {}) {
  if (!canFight(battle)) return false;
  const due = upcoming(battle, battleTables(battle));
  const step = stepsOf(due)[due.step];
  if (step?.kind === "fight") await fightPhase(place, due, step, said);
  else if (step?.kind === "morale") await moralePhase(place, due, said);
  else await reinforcePhase(place, due, said);
  return true;
}

/* ------------------------- before and beside the fight ------------------------- */

/**
 * Say what the two stances make of the meeting, and mark who is surprised.
 * @param {Place} place
 * @param {Battle} battle
 */
export async function meet(place, battle) {
  const situation = situationOf(battle);
  const surprised = surprises(situation);
  await writeBattle(place, battle.id, ({ a, b }) => ({ situation, a: { ...a, surprised: false }, b: { ...b, surprised } }));
  await postCard(place, battle, {
    title: loc("card.meets"),
    sections: [{ rows: SIDES.map((side) => ({ name: sideName(battle, side), detail: side === "b" && surprised ? loc("card.surprised") : "", total: loc(`stance.${battle[side].stance}`) })) }],
    lines: [`${loc("field.awareness")}: ${loc(`awareness.${battle.awareness}`)}`, `${loc("field.situation")}: ${loc(`situation.${situation}`)}`, loc("card.citeMeets")],
  }, []);
}

/** @typedef {{side: SideKey, zone: "right" | "center" | "left", range: FightStep["range"], stake: number, groups: number | null, vagaries?: number | null, vagary?: string}} ForayPlan `vagaries` is how many come, null where the die says it, and `vagary` the first of them where a hand picked it. */
/** @typedef {{ready: () => Promise<unknown>, choices: () => {value: string, label: string}[], draw: (place: Place, asked: {stake: number, count: number | null, first: string, defending: boolean | null}) => Promise<{stake: number, distance: number, surprise: number} | null>}} ForayVagaries The `foray-vagaries` contract (docs/lib/API.md). */

/** Who throws a foray's vagaries (JJ 116), null where no feature does. */
export const forayVagaries = () => /** @type {ForayVagaries | null} */ (/** @type {unknown} */ (services.get("foray-vagaries")));

/** @type {(battle: Battle, side: SideKey) => boolean | null} Whether an army holds its ground against the other, null where neither does. */
function defends(battle, side) {
  const [mine, theirs] = [battle[side].stance, battle[otherSide(side)].stance];
  if (battle.assault || (mine === "defensive") === (theirs === "defensive")) return null;
  return mine === "defensive";
}

/**
 * How the vagaries of a foray set it up, as they stand once thrown for.
 * @param {Place} place
 * @param {Battle} battle
 * @param {{side: SideKey, stake: number, vagaries?: number | null | undefined, vagary?: string | undefined}} plan
 */
async function setupBy(place, battle, { side, stake, vagaries = null, vagary = "" }) {
  const set = (await forayVagaries()?.draw(place, { stake, count: vagaries, first: vagary, defending: defends(battle, side) })) ?? { stake: 1, distance: 1, surprise: 0 };
  return { ...set, said: set.surprise === 0 ? "" : loc("card.surprise", { n: signed(set.surprise) }) };
}

/**
 * Who heroes face when they foray, and how far off each group stands (RR 466).
 * @param {Place} place
 * @param {Battle} battle
 * @param {ForayPlan} plan
 */
export async function foray(place, battle, { side, zone, range, stake: said, groups, vagaries, vagary }) {
  const distance = distanceOf(battle);
  const [dice, feet] = [String(distance?.[range] ?? ""), Number(distance?.[`${range}Feet`] ?? 0)];
  if (!dice) return false;
  const set = await setupBy(place, battle, { side, stake: said, vagaries, vagary });
  const [stake, nearer] = [said * set.stake, set.distance];
  /** @type {Rolled[]} */
  const rolls = [];
  const foe = otherSide(side);
  const there = holding(battle, foe, zone);
  const { figures } = battleTables(battle);
  const fitting = there.filter((unit) => (range === "artillery" ? unit.kind === "artillery" : range === "missile" && unit.missile));
  const foes = (fitting.length > 0 ? fitting : there).map((unit) => ({ ...unit, br: worthOf(battle, unit, figures) }));
  const most = battle.assault ? undefined : figures.groups;
  const count = groups ?? (most ? (await throwDice(`1d${most}`, rolls)).total : 1);
  /** @type {RollCardRow[]} */
  const far = [];
  const reach = [dice, feet, ...(nearer === 1 ? [] : [nearer])].join(" × ");
  for (let i = 1; i <= count; i += 1) {
    const { total } = await throwDice(dice, rolls);
    far.push({ name: loc("card.group", { n: String(i) }), detail: reach, trace: String(total), total: loc("card.feet", { n: String(total * feet * nearer) }) });
  }
  await postCard(place, battle, {
    title: loc("foray"),
    note: loc("card.stakes", { name: sideName(battle, side), stake: String(stake) }),
    sections: [{ title: loc("card.foes"), rows: foes.map((unit) => ({ name: unitName(unit), detail: loc("card.ofUnit", { troops: String(unit.troops ?? 0), br: String(unit.br) }), total: foesFor(unit, stake) })) }, { title: loc("card.distance"), rows: far }],
    lines: [foes.length === 0 ? loc("card.noFoes") : "", set.said, loc("card.forayAfter"), loc("card.citeForay")],
  }, rolls);
  return true;
}

/* ------------------------- after the fight ------------------------- */

/**
 * Pursue the beaten army: a throw for each unit that may, and the units run down.
 * @param {Place} place
 * @param {Battle} battle
 * @param {{modifier?: number | null, down?: number | null}} said
 */
export async function pursue(place, battle, { modifier = null, down = null } = {}) {
  const { loser } = battle;
  if (loser !== "a" && loser !== "b") return false;
  const tables = battleTables();
  const settled = { ...battle, units: battle.units.map((unit) => (unit.state === "disordered" ? { ...unit, state: /** @type {const} */ ("routed") } : unit)) };
  const { throwers, parts, victorPicks } = pursuitOf(settled, loser, tables);
  const bonus = modifier ?? totalOf(parts);
  /** @type {Rolled[]} */
  const rolls = [];
  /** @type {RollCardRow[]} */
  const rows = [];
  let caught = 0;
  for (const { unit, target } of throwers) {
    const { total } = await throwDice(`1d${D20}`, rolls);
    const hit = total === tables.figures.always || total + bonus >= target;
    if (hit) caught += 1;
    rows.push({ name: unitName(unit), detail: modifier === null ? partsText(parts) : loc("card.typed", { n: signed(bonus) }), trace: String(total), total: total + bonus, target, outcome: loc(hit ? "card.caught" : "card.away"), emphasis: hit ? "success" : "failure" });
  }
  const gone = runDown(unitsOf(settled, loser).filter(({ state }) => state !== "destroyed"), down ?? caught, victorPicks);
  const ids = new Set(gone.map(({ id }) => id));
  await writeBattle(place, battle.id, () => ({ stage: "aftermath", units: settled.units.map((unit) => (ids.has(unit.id) ? { ...unit, state: "destroyed" } : unit)) }));
  await postCard(place, battle, {
    title: loc("pursue"),
    sections: [{ rows }, { title: loc("card.loses", { name: sideName(battle, loser) }), rows: takenRows({ destroyed: gone, withdrawn: [] }) }],
    lines: [loc(victorPicks ? "card.victorPicks" : "card.loserPicks"), loc("card.citePursuit")],
  }, rolls);
  return true;
}

/**
 * Count what the battle left: the dead, the wounded, prisoners, spoils and experience.
 * @param {Place} place
 * @param {Battle} battle
 */
export async function countCost(place, battle) {
  const { loser } = battle;
  const { figures } = battleTables();
  if (loser !== "a" && loser !== "b") return false;
  const victor = otherSide(loser);
  const tolls = battle.units.map((unit) => tollOf(unit, unit.side === victor, figures));
  const spoils = spoilsOf(battle, loser, tolls, figures);
  const left = new Map(tolls.map((toll) => [toll.unit.id, toll.left]));
  await writeBattle(place, battle.id, ({ units }) => ({ stage: "done", units: units.map((unit) => ({ ...unit, left: left.get(unit.id) ?? unit.left })) }));
  const told = (/** @type {SideKey} */ side) => tolls.filter(({ unit }) => unit.side === side && !stands(unit)).map((toll) => ({
    name: unitName(toll.unit),
    detail: /** @type {const} */ (["dead", "back", "deserted", "prisoners"]).filter((key) => toll[key] > 0).map((key) => `${loc(`card.${key}`)} ${toll[key]}`).join(", "),
    total: toll.left, outcome: loc(`state.${toll.unit.state}`), emphasis: /** @type {const} */ ("failure"),
  }));
  const officers = tolls.filter(({ unit }) => !stands(unit) && (unit.led || unit.officer !== null)).map(({ unit }) => loc("card.officer", { name: unitName(unit), n: signed((unit.side === victor ? figures.winnerOfficer : figures.loserOfficer) ?? 0) }));
  const money = (/** @type {string} */ key, /** @type {number} */ value) => ({ name: loc(`card.${key}`), total: gpText(value) });
  await postCard(place, battle, {
    title: loc("count"),
    note: loc("card.leftNote"),
    sections: [
      ...SIDES.map((side) => ({ title: sideName(battle, side), rows: told(side) })),
      { title: loc("card.spoils", { name: sideName(battle, victor) }), rows: [money("wages", spoils.wages), { ...money("ransom", spoils.ransom), detail: loc("card.captives", { n: String(spoils.prisoners) }) }, money("total", spoils.total)] },
      { title: loc("card.xp"), rows: [money("leaderXp", spoils.leader), money("commanderXp", spoils.commanders), money("troopXp", spoils.troop)] },
    ],
    lines: [...officers, loc("card.citeCount")],
  }, []);
  return true;
}
