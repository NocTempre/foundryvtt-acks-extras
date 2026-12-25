// @ts-check
/**
 * What a lord hands down (RR 346), from the staging record `favorsPrinted` to
 * the engine table `favorsDuties` of the `domain` document: a row for each
 * entry, editable and open to rows a Judge adds. Which entries are duties, how
 * each is paid and which ones last is the procedure; the rolls, the names and
 * the gold are the page's. An entry whose roll was not read has no row.
 */
/** The document the table joins. */
export const FAVORS_DOC_ID = "domain";

/**
 * The engine tables and the raw table each is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({ [FAVORS_DOC_ID]: { favorsDuties: "favorsPrinted", dutyLoyalty: "loyaltyProse", monopolyCharter: "favorsPrinted" } });

/** @typedef {{side: "duty" | "favor" | "revoke", pays?: "month" | "tribute" | "loan", garrison?: boolean, arrives?: "coin" | "troops", lasts?: boolean, single?: boolean, charter?: boolean}} Entry */

/** @type {Record<string, Entry>} Each entry's part in the procedure, by its key in the staging record. */
const ENTRIES = Object.freeze({
  construction: { side: "duty", pays: "tribute" },
  scutage: { side: "duty", pays: "month", garrison: true, arrives: "coin" },
  council: { side: "duty" },
  arms: { side: "duty", arrives: "troops" },
  loan: { side: "duty", pays: "loan" },
  revoked: { side: "revoke" },
  monopoly: { side: "favor", single: true, charter: true },
  gift: { side: "favor", lasts: false },
  office: { side: "favor" },
  troops: { side: "favor", garrison: true },
  land: { side: "favor", lasts: false },
});

/**
 * The engine tables from the raw ones, none for a table with nothing read.
 * @param {{favorsPrinted?: Record<string, string | number | null>, loyaltyProse?: {eachExtra?: number | null}}} [raw]
 * @returns {Record<string, object>}
 */
export function assembleFavors({ favorsPrinted: read = {}, loyaltyProse } = {}) {
  const figure = (/** @type {string} */ key) => (typeof read[key] === "number" ? read[key] : null);
  const rows = Object.entries(ENTRIES).flatMap(([key, entry]) => {
    const min = figure(`${key}Min`);
    const name = read[`${key}Name`];
    if (min === null || typeof name !== "string") return [];
    return [{
      name,
      min,
      max: figure(`${key}Max`) ?? min,
      side: entry.side,
      pays: entry.pays ?? "none",
      gpPerFamily: figure(`${key}Gp`),
      capPerHexGp: figure(`${key}CapGp`),
      garrison: entry.garrison ?? false,
      arrives: entry.arrives ?? "",
      lasts: entry.lasts ?? true,
      single: entry.single ?? false,
      charter: entry.charter ?? false,
      favorUpTo: entry.side === "revoke" ? figure("revokeFavor") : null,
      sides: entry.side === "revoke" ? figure("revokeMax") : null,
    }];
  });
  const [volume, steps] = [figure("monopolyVolume"), figure("monopolySteps")];
  return {
    ...(volume === null && steps === null ? {} : { monopolyCharter: { volume, steps } }),
    ...(rows.length > 0 ? { favorsDuties: { rows } } : {}),
    ...(typeof loyaltyProse?.eachExtra === "number" ? { dutyLoyalty: { eachExtra: loyaltyProse.eachExtra } } : {}),
  };
}
