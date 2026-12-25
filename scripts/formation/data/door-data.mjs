// @ts-check
/* global foundry */
import { BATTER_UNITS } from "../door-types.mjs";

/**
 * Data model for the `acks-extras.door` Item sub-type: one kind of door, shared
 * by every door on a map that points at it. What is true of one door alone (its
 * lock, its spikes, whether it is stuck) stays on its wall (`doors.mjs`).
 * @augments {foundry.abstract.TypeDataModel<ReturnType<typeof DoorData.defineSchema>, Item.Implementation>}
 */
export default class DoorData extends foundry.abstract.TypeDataModel {
  /** @override */
  static defineSchema() {
    // Resolved here rather than at module scope, so the file imports without Foundry.
    const { BooleanField, HTMLField, NumberField, SchemaField, StringField } = foundry.data.fields;
    const count = () => new NumberField({ required: true, nullable: true, initial: null, min: 0, integer: true });
    return {
      forceMod: new NumberField({ required: true, nullable: false, initial: 0, integer: true }),
      helpers: new SchemaField({ single: count(), double: count() }),
      helpersAdd: new BooleanField({ initial: false }),
      batter: new SchemaField({
        count: count(),
        unit: new StringField({ required: true, initial: "turn", choices: () => Object.fromEntries(BATTER_UNITS.map((unit) => [unit, `ACKS-FORMATION.DOOR.unit.${unit}`])) }),
        tool: new StringField({ required: true, blank: true, initial: "" }),
      }),
      openChance: new NumberField({ required: true, nullable: true, initial: null, min: 0, max: 100, integer: true }),
      description: new HTMLField({ required: false, blank: true }),
    };
  }
}
