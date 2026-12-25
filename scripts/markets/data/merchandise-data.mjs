/* global foundry */
import { DEMAND_COLUMN_KEYS, MARKET_CLASS_COUNT, MERCHANDISE_TIERS } from "../merchandise-keys.mjs";

/**
 * Data model for the `acks-extras.merchandise` Item sub-type: one good in the
 * trade catalogue.
 *
 * The item is non-physical: no `cost`, no `weight6`. It defines a kind of
 * goods, not a load of them, so encumbrance never counts it. Every figure is
 * imported or typed by the Judge; an unread figure stays `null`, never a zero.
 */
export default class MerchandiseData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    // Resolved in the method, not at module scope: the offline harness imports
    // this file before it builds the `foundry` mock.
    const fields = foundry.data.fields;
    const figure = () => new fields.NumberField({ required: true, nullable: true, initial: null });
    const strings = () => new fields.ArrayField(new fields.StringField({ blank: false }), { initial: [] });
    return {
      /**
       * The catalogue key the markets look a good up by. A blank key is allowed
       * so a half-typed hand-made good still saves; the catalogue ignores it
       * until it is filled.
       */
      key: new fields.StringField({ required: true, blank: true, initial: "" }),

      /** The tier the good belongs to. */
      tier: new fields.StringField({ required: true, blank: false, initial: MERCHANDISE_TIERS[0], choices: [...MERCHANDISE_TIERS] }),

      /** What the good travels and sells in, as printed. */
      container: new fields.StringField({ required: false, blank: true, initial: "" }),

      /** Base price per stone, in gp. */
      pricePerStoneGp: figure(),

      /** One demand step of the price, in gp per stone. */
      priceStepGp: figure(),

      /** Stones on offer in a month, by market class, class I first. */
      dailyStones: new fields.ArrayField(figure(), {
        initial: () => Array.from({ length: MARKET_CLASS_COUNT }, () => null),
      }),

      /** The market classes, class I first, that offer the good only at an extreme of demand. */
      scarceIn: new fields.ArrayField(new fields.BooleanField({ initial: false }), {
        initial: () => Array.from({ length: MARKET_CLASS_COUNT }, () => false),
      }),

      /**
       * The demand modifier this good takes from the settlement's age band and
       * terrain, by column key; halves allowed. A column with no printed
       * modifier stays `null`.
       */
      environment: new fields.SchemaField(Object.fromEntries(DEMAND_COLUMN_KEYS.map((key) => [key, figure()]))),

      /** The demand modifier a settlement's dominant race applies, by race key. */
      racial: new fields.ObjectField({ initial: {} }),

      /** Where the good sits on the random-merchandise table, when it does. */
      random: new fields.SchemaField({
        table: new fields.StringField({ required: true, blank: true, initial: "", choices: ["", ...MERCHANDISE_TIERS] }),
        min: new fields.NumberField({ required: true, nullable: true, integer: true, initial: null }),
        max: new fields.NumberField({ required: true, nullable: true, integer: true, initial: null }),
        special: new fields.BooleanField({ initial: false }),
      }),

      /** The good is exempt from the transit tariff. */
      tariffExempt: new fields.BooleanField({ initial: false }),

      /** The good's price follows the season. */
      seasonalPrice: new fields.BooleanField({ initial: false }),

      /** The kinds of loot that sell as this good. */
      lootKinds: strings(),

      /** The equipment categories that sell as this good. */
      itemCategories: strings(),

      /** Other names the good goes by, for matching a name typed or printed elsewhere. */
      aliases: strings(),

      /**
       * The key of the good whose demand modifier this one takes in every
       * market, or blank. A good that shares has no demand rows of its own: the
       * generator leaves it out and `trueDemand` reads the other good's.
       */
      sharesDemandOf: new fields.StringField({ required: false, blank: true, initial: "" }),

      /**
       * The cookbook id of the power a trader must hold to trade this good, or
       * blank for a good anyone trades. A Judge may trade it for a trader without.
       */
      requiresPower: new fields.StringField({ required: false, blank: true, initial: "" }),

      description: new fields.HTMLField({ required: false, blank: true, initial: "" }),

      /** Where the figures were read from: the book id and the page reference. */
      source: new fields.SchemaField({
        book: new fields.StringField({ required: false, blank: true, initial: "" }),
        page: new fields.StringField({ required: false, blank: true, initial: "" }),
      }),
    };
  }
}
