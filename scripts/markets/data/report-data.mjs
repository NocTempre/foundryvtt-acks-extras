/* global foundry */
import { REPORT_OUTCOMES } from "../rules/reports.mjs";

/**
 * Data model for the `acks-extras.marketReport` Item sub-type: what one
 * character believes about one market's demand.
 *
 * The item is non-physical (no `cost`, no `weight6`) and lives on the trade
 * house, stamped with its owner through `lib/storage`. It holds only what its
 * owner believes: a good the owner chose waits with a null modifier until the
 * Judge answers it (a false assessment's figure is the Judge's own), so the
 * item never holds more than its owner has been told.
 */
export default class MarketReportData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    // Resolved in the method, not at module scope: the offline harness imports
    // this file before it builds the `foundry` mock.
    const fields = foundry.data.fields;
    const text = () => new fields.StringField({ required: true, blank: true, initial: "" });
    return {
      /** The market location the report is about. */
      marketUuid: text(),

      /** The market's name when the report was written, shown when the market is gone. */
      marketName: text(),

      /** The character who made the assessment. */
      assessorUuid: text(),

      /** The party the assessment was made for. */
      partyId: text(),

      /** World time (seconds) the assessment resolved. */
      time: new fields.NumberField({ required: true, integer: true, initial: 0 }),

      /** How the assessment went; `false` is never shown to a non-GM. */
      outcome: new fields.StringField({ required: true, blank: false, initial: REPORT_OUTCOMES[0], choices: [...REPORT_OUTCOMES] }),

      /**
       * The demand modifier believed for each good, by catalogue key, with the
       * label the report names it by. A null `dm` is a good the trader chose
       * that the Judge has not answered yet.
       */
      beliefs: new fields.ArrayField(
        new fields.SchemaField({
          category: new fields.StringField({ required: true, blank: false }),
          dm: new fields.NumberField({ required: true, nullable: true, integer: true, initial: null }),
          /** The market's own part of it, before any trade route moved it; null where the trader has not learned the two apart. */
          own: new fields.NumberField({ required: false, nullable: true, integer: true, initial: null }),
          /** The good's catalogue label when the belief was written; blank on a belief written before labels were stored. */
          label: new fields.StringField({ required: false, blank: true, initial: "" }),
        }),
        { initial: [] },
      ),

      /** Goods the owner may still choose to learn, left by a partial assessment (a false one looks the same). */
      picks: new fields.NumberField({ required: true, integer: true, min: 0, initial: 0 }),

      /** Reserved: prices a trader saw in a market month; nothing writes it. */
      pricesSeen: new fields.ArrayField(
        new fields.SchemaField({
          category: new fields.StringField({ required: true, blank: false }),
          monthStart: new fields.NumberField({ required: true, integer: true, initial: 0 }),
          priceCp: new fields.NumberField({ required: true, integer: true, initial: 0 }),
        }),
        { initial: [] },
      ),

      /** The owner's own notes. */
      notes: new fields.HTMLField({ required: false, blank: true, initial: "" }),
    };
  }
}
