// @ts-check
/**
 * Data model for the `acks-extras.venture` Item sub-type: a trading venture, kept
 * in the trade house. It holds who owns it and who runs it, and for each month
 * what was typed into its account and, once closed, what it came to.
 * @augments {foundry.abstract.TypeDataModel<ReturnType<typeof VentureData.defineSchema>, Item.Implementation>}
 */
export default class VentureData extends foundry.abstract.TypeDataModel {
  /** @override */
  static defineSchema() {
    // Resolved in the method, not at module scope: the offline harness imports
    // this file before it builds the `foundry` mock.
    const { fields } = foundry.data;
    const text = () => new fields.StringField({ required: true, blank: true, initial: "" });
    const figure = () => new fields.NumberField({ required: true, nullable: false, initial: 0 });
    return {
      members: new fields.ArrayField(new fields.SchemaField({
        uuid: text(),
        ownsPct: new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0, max: 100 }),
        /** Whether they ran it, and so take an operator's share. */
        runs: new fields.BooleanField({ initial: true }),
      })),
      months: new fields.ArrayField(new fields.SchemaField({
        /** The month's first second, which names it. */
        start: figure(),
        /** What was typed into the account by hand. */
        lines: new fields.ArrayField(new fields.SchemaField({ label: text(), gp: figure() })),
        /** Experience typed over what the share comes to. */
        gains: new fields.ArrayField(new fields.SchemaField({ uuid: text(), xp: figure() })),
        closed: new fields.BooleanField({ initial: false }),
        earnedGp: figure(),
        /** The account's worked lines and each member's part, as they stood when the month was closed. */
        account: new fields.ArrayField(new fields.SchemaField({ key: text(), gp: figure(), count: figure(), markets: new fields.ArrayField(text()), unknown: figure() })),
        shares: new fields.ArrayField(new fields.SchemaField({ uuid: text(), name: text(), note: text(), ownsPct: figure(), runs: new fields.BooleanField(), shareGp: figure(), thresholdGp: new fields.NumberField({ required: true, nullable: true, initial: null }), xp: figure(), typed: new fields.BooleanField() })),
      })),
      notes: new fields.HTMLField({ required: false, blank: true, initial: "" }),
    };
  }
}
