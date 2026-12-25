// @ts-check
/* global foundry */
/**
 * What a place keeps of the forays into it: a row for each level of its dungeon
 * and each group of monsters met in the wilds about it (`foray-logic.mjs`), and a
 * row for each room of its dungeon.
 */
import { TOWN_CLASSES, TOWN_FIGURES, TOWN_SHAPES } from "../town-logic.mjs";
import { bool, int, num, str } from "../../lib/fields.mjs";
import { AWARENESS, SITUATION_IDS, STAGES, STANCES, TERRAINS, UNIT_KINDS, UNIT_STATES, ZONES } from "../battle-logic.mjs";
import { ENGINES, MATERIALS, SITES } from "../siege-logic.mjs";
import { KINDS } from "../foray-logic.mjs";
import { BUILDING_DISTRICTS, BUILDING_SIZES, BUILDING_TYPES, BUILDING_USES } from "../building-logic.mjs";
import { ROOM_KINDS } from "../room-logic.mjs";

const count = () => num({ integer: true, min: 0 });
const tally = () => new foundry.data.fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 });

/** One platoon a company brings: its rating, its level, how much of it still stands and the save it throws. */
const unitField = () => new foundry.data.fields.SchemaField({
  id: str(),
  name: str(),
  uuid: str(),
  br: num({ min: 0 }),
  level: count(),
  strength: new foundry.data.fields.NumberField({ required: true, nullable: false, integer: true, min: 0, max: 100, initial: 100 }),
  save: num({ integer: true }),
});

/** One row; a blank figure is worked out, thrown for or not yet known. */
export const forayField = () => new foundry.data.fields.SchemaField({
  id: str(),
  kind: new foundry.data.fields.StringField({ required: true, initial: KINDS[0], choices: [...KINDS] }),
  name: str(),
  partyId: str(),
  out: new foundry.data.fields.ArrayField(str()),
  rear: new foundry.data.fields.ArrayField(str()),
  level: count(),
  size: str(),
  total: count(),
  left: count(),
  bare: tally(),
  attempt: count(),
  unknown: bool(),
  hired: bool(),
  xpTotal: count(),
  xpEach: count(),
  challenge: num({ integer: true }),
  lair: bool(),
  split: count(),
  weary: tally(),
  units: new foundry.data.fields.ArrayField(unitField()),
  situational: int(0),
  from: str(),
  travel: count(),
  lastAt: num({ integer: true }),
  todayTried: tally(),
  todayForays: tally(),
  cleared: tally(),
  xp: tally(),
  gp: tally(),
  done: bool(),
  edits: new foundry.data.fields.SchemaField({ strength: num({ integer: true }), steps: num({ integer: true }), modifier: num({ integer: true }) }),
});

/** One room of the place's dungeon as it was stocked (`room-logic.mjs`); a blank figure is not known. */
export const roomField = () => new foundry.data.fields.SchemaField({
  id: str(),
  name: str(),
  level: count(),
  kind: new foundry.data.fields.StringField({ required: true, initial: ROOM_KINDS[0], choices: [...ROOM_KINDS] }),
  what: str(),
  uuid: str(),
  count: count(),
  xp: count(),
  lair: bool(),
  letter: str(),
  // Whether what lives here holds the dungeon's master for its sovereign (RR 388).
  sovereign: bool(),
});

/** The caster who rules the dungeon (magic's `mastery.mjs`): the area they attune to in square feet, and the day they last drew power from it. */
export const masteryField = () => new foundry.data.fields.SchemaField({
  casterUuid: str(),
  area: count(),
  attuned: bool(),
  drawnOn: num({ integer: true }),
});

/** What the next rooms are stocked with, and the treasure chances a hand set over the page's. */
export const stockingField = () => new foundry.data.fields.SchemaField({
  level: count(),
  rooms: count(),
  empty: count(),
  trap: count(),
});

/**
 * A choice from a list, blank where none is made unless `initial` names one.
 * @param {readonly string[]} choices
 * @param {string} [initial]
 */
const pick = (choices, initial = "") => new foundry.data.fields.StringField({ required: true, blank: initial === "", initial, choices: [...choices] });

/** One building of the settlement as it was met (`building-logic.mjs`); a blank figure is worked out or not known. */
export const buildingField = () => new foundry.data.fields.SchemaField({
  id: str(),
  name: str(),
  size: pick(BUILDING_SIZES, BUILDING_SIZES[0]),
  type: pick(BUILDING_TYPES, BUILDING_TYPES[0]),
  district: pick(BUILDING_DISTRICTS, BUILDING_DISTRICTS[0]),
  use: pick(BUILDING_USES),
  units: count(),
  people: str(),
  trade: str(),
  goods: str(),
  walls: str(),
  roof: str(),
  wages: count(),
  coin: count(),
  worth: count(),
  times: count(),
});

/** The settlement itself (`town-logic.mjs`): what it is worked out from, who of note lives there by level, and what it holds. */
export const townField = () => new foundry.data.fields.SchemaField({
  families: count(),
  marketClass: new foundry.data.fields.NumberField({ required: true, nullable: true, integer: true, min: 1, max: 6, initial: null }),
  shape: pick(TOWN_SHAPES, TOWN_SHAPES[0]),
  roster: new foundry.data.fields.ArrayField(new foundry.data.fields.SchemaField(Object.fromEntries(["level", ...TOWN_CLASSES].map((key) => [key, new foundry.data.fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 })])))),
  figures: new foundry.data.fields.SchemaField(Object.fromEntries(TOWN_FIGURES.map((key) => [key, count()]))),
});

/** What the next building is to be, blank where the dice say. */
export const quarterField = () => new foundry.data.fields.SchemaField({
  size: pick(BUILDING_SIZES),
  type: pick(BUILDING_TYPES),
  district: pick(BUILDING_DISTRICTS, BUILDING_DISTRICTS[0]),
});

/** One unit of an army (`battle-logic.mjs`); `left` is what the count after the battle left of it. */
const battleUnitField = () => new foundry.data.fields.SchemaField({
  id: str(),
  side: pick(["a", "b"], "a"),
  name: str(),
  kind: pick(UNIT_KINDS, UNIT_KINDS[0]),
  troops: count(),
  br: num({ min: 0 }),
  zone: pick(ZONES, "reserve"),
  missile: bool(),
  loose: bool(),
  led: bool(),
  officer: num({ integer: true }),
  morale: int(0),
  wage: num({ min: 0 }),
  xp: num({ min: 0 }),
  state: pick(UNIT_STATES, UNIT_STATES[0]),
  left: count(),
  breach: bool(),
  engine: pick(["", ...ENGINES]),
  // The creature the unit is, or the company it came from and which of its bodies.
  uuid: str(),
  groupUuid: str(),
  stackKey: str(),
  written: bool(),
});

/** One of the two armies: its stance, its commander, and what stands for or against all its units. */
const battleSideField = () => new foundry.data.fields.SchemaField({
  name: str(),
  stance: pick(STANCES, STANCES[0]),
  strategic: int(0),
  leader: bool(true),
  morale: int(0),
  right: count(),
  center: count(),
  left: count(),
  surprised: bool(),
  ground: bool(),
  trapped: bool(),
  homeland: int(0),
  attack: int(0),
  relief: int(0),
  fresh: tally(),
});

/** One battle fought at the place (`battle.mjs`). */
export const battleField = () => new foundry.data.fields.SchemaField({
  id: str(),
  name: str(),
  awareness: pick(AWARENESS, AWARENESS[0]),
  situation: pick(SITUATION_IDS, SITUATION_IDS[0]),
  terrain: pick(Object.keys(TERRAINS), "grassland"),
  stage: pick(STAGES, STAGES[0]),
  turn: new foundry.data.fields.NumberField({ required: true, nullable: false, integer: true, min: 1, initial: 1 }),
  step: tally(),
  loser: pick(["a", "b"]),
  chase: new foundry.data.fields.NumberField({ required: false, nullable: true, initial: null }),
  assault: bool(),
  dungeon: bool(),
  capacity: count(),
  breaches: tally(),
  a: battleSideField(),
  b: battleSideField(),
  units: new foundry.data.fields.ArrayField(battleUnitField()),
});

/** An amount that is nothing until it is typed or worked out. */
const amount = (initial = 0) => new foundry.data.fields.NumberField({ required: true, nullable: false, min: 0, initial });

/** Engines of one kind one of the armies has (`siege-logic.mjs`). */
const siegeEngineField = () => new foundry.data.fields.SchemaField({
  id: str(),
  side: pick(["a", "b"], "a"),
  engine: pick(ENGINES, ENGINES[0]),
  count: tally(),
  firing: bool(true),
});

/** One mine dug under the walls, and the countermine against it. */
const siegeMineField = () => new foundry.data.fields.SchemaField({ id: str(), name: str(), rate: amount(), counter: amount(), done: amount(), petard: str() });

/** One siege the place stands (`siege.mjs`): the stronghold, the ring around it, the engines and the mines. */
export const siegeField = () => new foundry.data.fields.SchemaField({
  id: str(),
  name: str(),
  material: pick(MATERIALS, MATERIALS[0]),
  value: num({ min: 0 }),
  shp: count(),
  capacity: count(),
  dealt: amount(),
  mended: amount(),
  opened: tally(),
  repair: amount(),
  site: pick(["", ...SITES]),
  besiegers: tally(),
  defenders: tally(),
  attacker: int(0),
  defender: int(0),
  land: amount(100),
  ships: tally(),
  navy: tally(),
  feet: amount(),
  blockaded: bool(),
  prepared: tally(),
  stores: amount(),
  weekly: num({ min: 0 }),
  ammunition: amount(100),
  spent: amount(),
  days: tally(),
  length: count(),
  brief: bool(),
  engines: new foundry.data.fields.ArrayField(siegeEngineField()),
  mines: new foundry.data.fields.ArrayField(siegeMineField()),
});
