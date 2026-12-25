// @ts-check
/**
 * The charters of monopoly a lord grants (RR 346): which favors are charters,
 * what several come to for one trader, and what stands against granting one.
 * Pure module: the page's figures are handed in.
 */

/** @typedef {{on: boolean, goods: string[], holderUuid: string, volume: number | null, steps: number | null}} Charter  `volume` and `steps` are typed over the page's */
/** @typedef {{volume?: number | null, steps?: number | null}} Printed  The page's two figures. */
/** @typedef {{volume: number | null, steps: number | null}} Terms */
/** @typedef {"given" | "above" | "held" | "clanhold"} Clash  Granted to another vassal of the lord, granted to another by the lord's own lord, held by the lord himself, or a clanhold vassal, which can be granted none (RR 354). */

/** @returns {Charter} a charter with nothing chosen */
export const blankCharter = () => ({ on: true, goods: [], holderUuid: "", volume: null, steps: null });

/**
 * Whether a favor is a charter: marked so, or named for an entry of the table that is.
 * @param {{label: string, charter?: Charter}} favor
 * @param {{name: string, charter?: boolean}[]} entries
 */
export const isCharter = ({ label, charter }, entries) => Boolean(charter?.on) || entries.some((entry) => entry.charter === true && entry.name === label);

/**
 * What a charter is worked at: what a hand typed, else the page's; null where neither gives a figure.
 * @param {Pick<Charter, "volume" | "steps">} charter
 * @param {Printed} printed
 * @returns {Terms}
 */
export const termsOf = ({ volume, steps }, printed) => ({ volume: volume ?? printed.volume ?? null, steps: steps ?? printed.steps ?? null });

/**
 * What the charters one trader holds in a good come to in one market: the best of each figure, since a charter
 * over a realm and one over a part of it are one monopoly. A figure nobody gives changes nothing.
 * @param {(Terms & {name: string})[]} held
 * @returns {{volume: number, steps: number, name: string} | null}
 */
export function bestTerms(held) {
  if (held.length === 0) return null;
  return { volume: Math.max(...held.map(({ volume }) => volume ?? 1)), steps: Math.max(...held.map(({ steps }) => steps ?? 0)), name: held.map(({ name }) => name).join(", ") };
}

/**
 * What stands against a lord granting a good to a vassal.
 * @param {string} good
 * @param {{given: string[], above: string[], held: string[], clanhold: boolean}} known the goods granted to the lord's other vassals, by the lord's own lord to others, and to the lord; and whether the vassal is a clanhold
 * @returns {Clash[]}
 */
export function clashesOf(good, { given, above, held, clanhold }) {
  /** @type {[Clash, boolean][]} */
  const tests = [["clanhold", clanhold], ["given", given.includes(good)], ["above", above.includes(good)], ["held", held.includes(good)]];
  return tests.flatMap(([clash, stands]) => (stands ? [clash] : []));
}
