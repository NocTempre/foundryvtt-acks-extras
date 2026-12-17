// @ts-check
/**
 * Thrown inside a derivation where a table has no stored form: `list` where a
 * column would hold a list, `stated` where the structure a row's spec states
 * cannot be rebuilt from the row's key. `catalogRowOf` answers it as the table
 * left uncoded.
 */
export class Uncoded extends Error {
  /** @type {"list" | "stated"} */
  reason;

  /**
   * @param {"list" | "stated"} reason
   * @param {string} where what the message names
   */
  constructor(reason, where) {
    super(`derived catalog: ${where} has no stored form (${reason})`);
    this.reason = reason;
  }
}
