// @ts-check
/**
 * Data model for the `acks-extras.tradeRoute` Item sub-type: one steady trade
 * route, held by the venturer who established it (RR p. 41). It is
 * non-physical (no `cost`, no `weight6`), and holds the two markets it joins and
 * the good dealt in at each; what the route is worth is read from the imported
 * table when a day resolves, unless a figure is typed here.
 * @augments {foundry.abstract.TypeDataModel<ReturnType<typeof TradeRouteData.defineSchema>, Item.Implementation>}
 */
export default class TradeRouteData extends foundry.abstract.TypeDataModel {
  /** @override */
  static defineSchema() {
    // Resolved in the method, not at module scope: the offline harness imports
    // this file before it builds the `foundry` mock.
    const { fields } = foundry.data;
    const picked = () => new fields.ArrayField(new fields.StringField({ required: true, blank: true, initial: "" }));
    const typed = () => new fields.NumberField({ required: false, nullable: true, integer: true, initial: null });
    return {
      /** The market locations at its ends, by uuid. */
      markets: picked(),
      /** The good dealt in at each of them, in the same order, by catalogue key. */
      goods: picked(),
      /** What it adds to impact and the price steps in its holder's favour, where typed over the book's; null for the book's. */
      impact: typed(),
      priceSteps: typed(),
      notes: new fields.HTMLField({ required: false, blank: true, initial: "" }),
    };
  }
}
