// @ts-check
/**
 * Data model for the `acks-extras.tradeRoute` Item sub-type: one steady trade
 * route, held by the venturer who established it (RR p. 41). It is
 * non-physical (no `cost`, no `weight6`), and holds which markets it joins and
 * which goods it carries, as many as are picked; what the route is worth is
 * read from the imported table when a day resolves.
 * @augments {foundry.abstract.TypeDataModel<ReturnType<typeof TradeRouteData.defineSchema>, Item.Implementation>}
 */
export default class TradeRouteData extends foundry.abstract.TypeDataModel {
  /** @override */
  static defineSchema() {
    // Resolved in the method, not at module scope: the offline harness imports
    // this file before it builds the `foundry` mock.
    const { fields } = foundry.data;
    const picked = () => new fields.ArrayField(new fields.StringField({ required: true, blank: true, initial: "" }));
    return {
      /** The market locations at its ends, by uuid. */
      markets: picked(),
      /** The goods, by catalogue key. */
      goods: picked(),
      notes: new fields.HTMLField({ required: false, blank: true, initial: "" }),
    };
  }
}
