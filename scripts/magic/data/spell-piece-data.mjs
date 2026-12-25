// @ts-check
/* global foundry */
import { effectsField } from "../../lib/fields.mjs";

/**
 * Data model for the `acks-extras.spellPiece` Item sub-type: one priced effect,
 * target, duration, range, save or source a custom spell is built from.
 * @augments {foundry.abstract.TypeDataModel<ReturnType<typeof SpellPieceData.defineSchema>, Item.Implementation>}
 */
export default class SpellPieceData extends foundry.abstract.TypeDataModel {
  /** @override */
  static defineSchema() {
    // Resolved here rather than at module scope, so the file imports without Foundry.
    const { ArrayField, BooleanField, NumberField, StringField } = foundry.data.fields;
    const text = (initial = "") => new StringField({ required: true, blank: true, initial });
    return {
      // A `BUILD_PARTS` key, and the spell types it is offered to; none is every type.
      part: text("effect"),
      types: new ArrayField(text()),
      // Points, or a factor where it multiplies.
      figure: new NumberField({ required: true, nullable: true, initial: null }),
      times: new BooleanField({ required: true, initial: false }),
      // What it does at the cast (`spell-pieces.mjs`): the piece's name, its numbers with a comma between each, and what it names.
      piece: text(),
      numbers: text(),
      kind: text(),
      // Effect rows of its own, where no piece says what it does.
      effects: effectsField(),
      // The heading the list shows it under.
      group: text(),
    };
  }
}
