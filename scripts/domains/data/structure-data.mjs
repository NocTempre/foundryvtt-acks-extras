// @ts-check
/* global foundry */
/**
 * Data model for the `acks-extras.structure` Item sub-type: a tower, a wall or
 * another building of a stronghold, one item for as many as stand alike.
 * @augments {foundry.abstract.TypeDataModel<ReturnType<typeof StructureData.defineSchema>, Item.Implementation>}
 */
export default class StructureData extends foundry.abstract.TypeDataModel {
  /** @override */
  static defineSchema() {
    // Resolved here rather than at module scope, so the file imports without Foundry.
    const { NumberField, StringField } = foundry.data.fields;
    const figure = () => new NumberField({ required: true, nullable: true, initial: null });
    return {
      count: new NumberField({ required: true, nullable: false, initial: 1, min: 0, integer: true }),
      ac: figure(),
      unitCapacity: figure(),
      shp: figure(),
      // What all of them cost together, and what unpaid upkeep has taken off it.
      costGp: figure(),
      wornGp: new NumberField({ required: true, nullable: false, initial: 0, min: 0 }),
      // The world time a construction project was finished; blank on one made by hand.
      raisedAt: new NumberField({ required: true, nullable: true, initial: null, integer: true }),
      note: new StringField({ required: true, blank: true, initial: "" }),
    };
  }
}
