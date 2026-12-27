// @ts-check
/* global foundry */
/** What a place stores for its Judge alone: who of it wakes again after a death, and the hidden ways out of it. */
import { num, str } from "../lib/fields.mjs";

/** @typedef {{uuid: string, name: string, won: boolean, diedAt: number | null}} ReturnRow somebody who wakes again; `won` for one the party has won over, `diedAt` the world's time of the death they are to wake from */
/** @typedef {{wakeUuid: string, ended: boolean, wonLabel: string, rows: ReturnRow[]}} Returns `wakeUuid` is the place they wake in, `ended` once nobody returns any more, and `wonLabel` what the Judge calls those won over */
/** @typedef {{id: string, from: string, fromUuid: string, to: string, toUuid: string, how: string, foundBy: {uuid: string, name: string}[]}} Way `from` and `to` are the names of what no document stands for */

/** The pages of a place that name the book pages they are played by. */
const CITED = /** @type {const} */ (["cause", "encounters", "returns", "ways"]);
/** @typedef {Record<typeof CITED[number], string>} Cites */

/** The book pages each of the Judge's pages is played by, as a Judge or an import names them. */
export const citesField = () => new foundry.data.fields.SchemaField(Object.fromEntries(CITED.map((id) => [id, str()])));

/** Those who wake again after a death at a place. */
export const returnsField = () => {
  const { ArrayField, BooleanField, SchemaField } = foundry.data.fields;
  return new SchemaField({
    wakeUuid: str(),
    ended: new BooleanField({ initial: false }),
    wonLabel: str(),
    rows: new ArrayField(new SchemaField({ uuid: str(), name: str(), won: new BooleanField({ initial: false }), diedAt: num() })),
  });
};

/** The hidden ways out of a place. */
export const waysField = () => {
  const { ArrayField, SchemaField } = foundry.data.fields;
  return new ArrayField(new SchemaField({ id: str(), from: str(), fromUuid: str(), to: str(), toUuid: str(), how: str(), foundBy: new ArrayField(new SchemaField({ uuid: str(), name: str() })) }));
};
