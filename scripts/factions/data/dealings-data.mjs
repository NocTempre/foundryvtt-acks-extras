// @ts-check
/* global foundry */
/** The fields an organisation keeps of its dealings: what it does for outsiders, how one joins it, what a member owes and gets, and who has asked to join. */
import { bool, int, num, str } from "../../lib/fields.mjs";
import { OUTCOMES, PART_KINDS, SERVICES, WAIT_UNITS } from "../dealings-logic.mjs";

const { ArrayField, SchemaField, StringField } = foundry.data.fields;

/**
 * @template {foundry.data.fields.DataSchema} S
 * @param {S} schema
 */
const rows = (schema) => new ArrayField(new SchemaField(schema));
const choice = (/** @type {readonly string[]} */ choices) => new StringField({ required: true, blank: choices.includes(""), initial: choices[0], choices: [...choices] });

export const dealingsFields = () => ({
  services: rows({ does: choice(SERVICES), text: str(), note: str(), page: str(), percent: num({ min: 0 }), friendPercent: num({ min: 0 }), alignment: str(), classes: str(), hidden: bool() }),
  joining: new SchemaField({
    who: str(), fee: num({ min: 0 }), wait: str(), waitUnit: choice(WAIT_UNITS), call: str(), title: str(), page: str(), hidden: bool(),
    // The throw: its dice, what they must reach, or the table that says what the total means.
    dice: str(), target: num({ integer: true }), tableUuid: str(),
    parts: rows({ kind: choice(PART_KINDS), label: str(), key: str(), alignment: str(), rank: int(1, { min: 1 }), each: bool(), value: num() }),
    // What a row of that table leads to, by its place in the table from 1.
    outcomes: rows({ at: int(1, { min: 1 }), does: choice(OUTCOMES), wait: str(), waitUnit: choice(WAIT_UNITS) }),
  }),
  duties: rows({ text: str(), figure: str(), page: str(), hidden: bool() }),
  applicants: rows({
    uuid: str(), name: str(), paid: num({ min: 0 }), gift: num({ min: 0 }),
    // The parts a Judge counts for this one, by their place among the parts.
    counted: new ArrayField(int(0, { min: 0 })),
    // World time from which the interview, or once passed the answer, may come.
    readyAt: num({ integer: true }), passed: bool(),
  }),
});
