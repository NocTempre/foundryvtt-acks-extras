// @ts-check
/**
 * Data model for the `acks-extras.ledger` journal page sub-type: one month of
 * a ledger's rows, kept as rows. Built at `init`, as an offline harness reads
 * this file before it has a `foundry` to extend.
 * @returns {new (...args: never[]) => object}
 */
export function ledgerModel() {
  const Base = /** @type {new (...args: never[]) => object} */ (/** @type {unknown} */ (foundry.abstract.TypeDataModel));
  return class LedgerPageData extends Base {
    /** @returns {object} */
    static defineSchema() {
      const { fields } = foundry.data;
      return {
        kind: new fields.StringField({ required: true, blank: true, initial: "" }),
        /** The first second of the month the page covers. */
        start: new fields.NumberField({ required: true, nullable: false, initial: 0 }),
        rows: new fields.ArrayField(new fields.ObjectField()),
      };
    }
  };
}
