// @ts-check
/* global foundry */
/** What a place keeps of each construction project on it (`site-logic.mjs`, `Work`). */
import { bool, num, str } from "../../lib/fields.mjs";
import { ENGINE_TYPES, MATERIALS, MUD_WAYS, SITE_KINDS, WORKERS } from "../site-logic.mjs";

/** @typedef {readonly string[]} Choices */

const amount = () => num({ min: 0 });
const tally = () => new foundry.data.fields.NumberField({ required: true, nullable: false, min: 0, initial: 0 });
const heads = () => new foundry.data.fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 });
const one = (/** @type {Choices} */ choices) => new foundry.data.fields.StringField({ required: true, initial: choices[0] ?? "", choices: [...choices] });
const oneOrNone = (/** @type {Choices} */ choices) => new foundry.data.fields.StringField({ required: false, blank: true, initial: "", choices: [...choices] });

const crewField = () => new foundry.data.fields.SchemaField({ worker: one(WORKERS), count: heads(), load: amount(), rate: amount(), wage: amount(), until: num({ integer: true }) });

/** One project; a blank figure is worked out from the page. */
export const workField = () => new foundry.data.fields.SchemaField({
  id: str(),
  name: str(),
  kind: one(SITE_KINDS),
  engine: oneOrNone(ENGINE_TYPES),
  cost: amount(),
  volume: amount(),
  material: oneOrNone(MATERIALS),
  design: str(),
  times: amount(),
  curved: bool(),
  shp: amount(),
  floor: amount(),
  perimeter: amount(),
  haul: amount(),
  bought: tally(),
  scavenged: tally(),
  crew: new foundry.data.fields.ArrayField(crewField()),
  engineers: heads(),
  siegeEngineers: heads(),
  crewMost: num({ integer: true, min: 0 }),
  mud: oneOrNone(MUD_WAYS),
  mudDays: num({ integer: true, min: 0 }),
  walls: heads(),
  casts: heads(),
  rate: amount(),
  wages: amount(),
  done: tally(),
  spent: tally(),
  worn: heads(),
  lastAt: num({ integer: true }),
});
