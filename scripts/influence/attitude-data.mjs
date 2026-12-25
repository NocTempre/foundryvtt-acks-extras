/* global foundry */
/**
 * Data model for the `acks-extras.attitude` Item subtype — a stored
 * relationship: a target, the current attitude (ladder index 0-4), the favors
 * between the two, and the number of influence attempts used per tone.
 */
const fields = foundry.data.fields;

/** The data model for the `attitude` Item subtype. */
export default class AttitudeData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      targetUuid: new fields.StringField({ required: false, blank: true }),
      targetName: new fields.StringField({ required: false, blank: true }),
      targetImg: new fields.StringField({ required: false, blank: true }),
      // Current attitude on the 5-rung ladder (0 = Hostile … 4 = Friendly).
      attitude: new fields.NumberField({ required: true, initial: 2, min: 0, max: 4, integer: true }),
      // Whether a rung past Neutral was won by intimidation: Intimidated or Overawed, not Indifferent or Friendly (JJ 86).
      cowed: new fields.BooleanField({ required: true, initial: false }),
      // The attitude in force only while the holder is by (a Mystic Aura's), and what makes it so. Null is none.
      near: new fields.NumberField({ required: false, nullable: true, initial: null, min: 0, max: 4, integer: true }),
      nearWhy: new fields.StringField({ required: false, blank: true }),
      // Favors between the two, newest last: `owes` names the debtor, the target or the holder of this item.
      favors: new fields.ArrayField(new fields.SchemaField({
        owes: new fields.StringField({ required: true, initial: "target", choices: ["target", "holder"] }),
        count: new fields.NumberField({ required: true, initial: 1, min: 1, integer: true }),
        reason: new fields.StringField({ required: false, blank: true }),
        time: new fields.NumberField({ required: true, initial: 0, integer: true }),
        repaid: new fields.BooleanField({ required: true, initial: false }),
      })),
      // Attempts-to-influence used per tone (the next attempt level to resume at).
      attempts: new fields.SchemaField({
        diplomacy: new fields.NumberField({ required: true, initial: 0, min: 0, integer: true }),
        intimidation: new fields.NumberField({ required: true, initial: 0, min: 0, integer: true }),
        seduction: new fields.NumberField({ required: true, initial: 0, min: 0, integer: true }),
      }),
      notes: new fields.HTMLField({ required: false, blank: true }),
    };
  }
}
