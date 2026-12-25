// @ts-check
/**
 * How many rounds a character runs before saving against being winded (RR p. 263).
 *
 * A transform over the staging record the `formation` extraction keeps
 * (`runningProse.rounds`, the window after the page's own anchor). It reads no
 * source: it registers the whole number the window opens on as the engine table
 * `runRounds` of the `formation` document, beside the tables
 * `formation-binding.mjs` assembles. Where the window carries none the table is
 * left out, and no runner is then asked for the save.
 */
/** The document the count joins; the same id the formation binding writes. */
export const RUN_ROUNDS_DOC_ID = "formation";

/**
 * The engine table and the raw table it is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({
  [RUN_ROUNDS_DOC_ID]: { runRounds: "runningProse" },
});

/**
 * The engine table from the raw ones, or nothing.
 * @param {{runningProse?: {rounds?: string}}} [raw]
 * @returns {{runRounds?: number}}
 */
export function assembleRunRounds(raw = {}) {
  const rounds = Number(/\d+/u.exec(raw.runningProse?.rounds ?? "")?.[0]);
  return rounds > 0 ? { runRounds: rounds } : {};
}
