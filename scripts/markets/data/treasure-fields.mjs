// @ts-check
/* global foundry */
/**
 * What a market keeps of treasure sold in it. The city's terms, the fence's and
 * the sales stand apart: a fence's terms are one faction's, so they are read
 * through `fenceTerms` (`engine/treasure-terms.mjs`) alone and can move to it.
 * A blank figure takes the imported one.
 */
import { str } from "../../lib/fields.mjs";

/** The schema fields, by name, composed into a market's goods. */
export function treasureFields() {
  const { fields } = foundry.data;
  const figure = (/** @type {number[]} */ ...[max]) => new fields.NumberField({ required: false, nullable: true, initial: null, min: 0, ...(max === undefined ? {} : { max }) });
  return {
    treasureTax: new fields.SchemaField({
      /** Null until a Judge or an import says. */
      on: new fields.BooleanField({ required: false, nullable: true, initial: null }),
      chance: figure(100),
      step: figure(100),
      stepGp: figure(),
      share: figure(100),
      picture: str(),
    }),
    treasureFence: new fields.SchemaField({
      share: figure(100),
      friendShare: figure(100),
      /** The parties it counts as friends, by id. */
      friends: new fields.ArrayField(str()),
      /** Whether it turns away anyone openly Lawful. */
      refusesLawful: new fields.BooleanField({ initial: false }),
    }),
    /** Treasure sold here, by party; one party's rows add up to what it sold, a Judge's correction being a row too. */
    treasureSales: new fields.ArrayField(new fields.SchemaField({ partyId: str(), time: new fields.NumberField({ required: true, nullable: false, integer: true, initial: 0 }), gp: new fields.NumberField({ required: true, nullable: false, initial: 0 }) })),
  };
}
