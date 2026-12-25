// @ts-check
/**
 * How a realm is laid out (JJ pp. 197-209), Foundry-free: what kind it is, how
 * many people live in it, what its ruler holds and what each vassal is left.
 * The order of the kinds and the steps are the procedure; every figure is
 * passed in from the imported tables, and a figure not imported leaves blank
 * what reads it.
 */

/** The kinds of realm, largest first: each divides into the one after it. */
export const REALM_KINDS = Object.freeze(["empire", "kingdom", "principality", "duchy", "county", "viscounty", "barony"]);

/** The kinds whose ruler's own domain is a capital's crowded country (JJ 204). */
const CAPITALS = Object.freeze(["empire", "kingdom", "principality"]);

/**
 * One kind of realm as the page prints it.
 * @typedef {object} KindRow
 * @property {string} kind
 * @property {string} [level] the level its ruler is expected to have
 * @property {number | null} lowFamilies
 * @property {number | null} highFamilies
 * @property {number | null} lowHexes
 * @property {number | null} highHexes
 * @property {number | null} own the families of its ruler's own domain
 * @property {number | null} strongholdGp
 * @property {number | null} lowIncome
 * @property {number | null} highIncome
 * @property {number | null} lowUrban
 * @property {number | null} highUrban
 * @property {number | null} [lowVassals]
 * @property {number | null} [highVassals]
 */
/** @typedef {{families: number, name: string, low: number, high: number, marketClass: number}} SettlementRow */
/** @typedef {{capitalLow?: number | null, capitalHigh?: number | null, frontier?: number | null, civilized?: number | null, borderlands?: number | null}} RealmFigures */
/** @typedef {{kinds: KindRow[], settlements: SettlementRow[], figures: RealmFigures}} RealmTables */

/**
 * What a plan starts from; a blank is worked out.
 * @typedef {{kind: string, families: number | null, vassals: number | null, hexes: number | null, density: number | null, ownDensity: number | null, miles: number | null}} RealmPlan
 */

/**
 * One realm laid out: the whole of it, its ruler's own domain, and its largest settlement.
 * @typedef {object} Realm
 * @property {string} kind
 * @property {string} level
 * @property {number | null} families
 * @property {number | null} own
 * @property {number | null} ownHexes
 * @property {number | null} hexes
 * @property {{name: string, families: number, marketClass: number} | null} settlement
 * @property {number | null} strongholdGp
 * @property {number | null} incomeGp
 */

/**
 * The figure this far between two, or the one there is.
 * @param {number} share 0 at the least, 1 at the most
 * @param {number | null | undefined} low
 * @param {number | null | undefined} high
 * @returns {number | null}
 */
function between(share, low, high) {
  if (low === null || low === undefined) return null;
  return Math.round(low + Math.min(Math.max(share, 0), 1) * ((high ?? low) - low));
}

/**
 * How far a figure lies between the least and the most, the middle where the two are one.
 * @param {number} value
 * @param {number | null | undefined} low
 * @param {number | null | undefined} high
 */
const shareOf = (value, low, high) => (typeof low === "number" && typeof high === "number" && high > low ? (value - low) / (high - low) : 1 / 2);

/**
 * The first kind, smallest first, that reaches this figure; the largest where none does.
 * @param {KindRow[]} kinds
 * @param {number} value
 * @param {"highFamilies" | "highHexes"} most
 * @returns {string}
 */
const reaching = (kinds, value, most) => (kinds.findLast((row) => value <= (row[most] ?? 0)) ?? kinds[0])?.kind ?? "";

/**
 * What kind of realm it is: the one said, else the one its families or its hexes make it (JJ 198).
 * @param {RealmPlan} plan
 * @param {KindRow[]} kinds
 * @returns {string} "" where nothing says
 */
export function kindOf({ kind, families, hexes }, kinds) {
  if (kind) return kind;
  if (families !== null) return reaching(kinds, families, "highFamilies");
  return hexes === null ? "" : reaching(kinds, hexes, "highHexes");
}

/**
 * How many vassals a realm of this many families has, by where it lies between the least and the most of its kind.
 * @param {KindRow} row
 * @param {number} families
 * @returns {number | null}
 */
export const vassalsFor = (row, families) => between(shareOf(families, row.lowFamilies, row.highFamilies), row.lowVassals, row.highVassals);

/**
 * The families of a realm of this kind with this many vassals.
 * @param {KindRow} row
 * @param {number | null} vassals
 * @returns {number | null}
 */
export const familiesFor = (row, vassals) => between(shareOf(vassals ?? 0, row.lowVassals, vassals === null ? null : row.highVassals), row.lowFamilies, row.highFamilies);

/**
 * The families of a realm that covers these hexes: its ruler's own, and the rest of the land as thickly settled as the realm (JJ 206).
 * @param {KindRow} row
 * @param {{hexes: number, density: number | null, ownDensity: number | null}} land
 * @returns {number | null}
 */
export function familiesOn(row, { hexes, density, ownDensity }) {
  const own = hexesFor(row.own, ownDensity);
  return own === null || density === null || row.own === null ? null : row.own + Math.max(hexes - own, 0) * density;
}

/**
 * How many hexes hold these families, one at the least; null where either is not known.
 * @param {number | null} families
 * @param {number | null} density families to a hex
 * @returns {number | null}
 */
const hexesFor = (families, density) => (families === null || density === null || density <= 0 ? null : Math.max(Math.round(families / density), 1));

/**
 * The largest settlement of a realm, as far up its row as the realm's families are (JJ 200).
 * @param {number | null} families
 * @param {SettlementRow[]} settlements
 */
function settlementOf(families, settlements) {
  if (families === null) return null;
  const at = settlements.findLastIndex((row) => families >= row.families);
  const { [at]: row, [at + 1]: next } = settlements;
  if (!row) return null;
  const size = between(shareOf(families, row.families, next?.families ?? null), row.low, row.high) ?? row.low;
  return { name: row.name, families: size, marketClass: row.marketClass };
}

/**
 * The families to a hex of a ruler's own domain, a capital's where the ruler holds one and no figure is said (JJ 204).
 * @param {string} kind
 * @param {{density: number | null, ownDensity: number | null}} said
 * @param {RealmFigures} figures
 * @returns {number | null}
 */
export const ownDensityOf = (kind, { density, ownDensity }, figures) => ownDensity ?? (CAPITALS.includes(kind) ? between(1 / 2, figures.capitalLow, figures.capitalHigh) : null) ?? density;

/**
 * A realm of this kind and this many families, laid out (JJ 199-207).
 * @param {KindRow} row
 * @param {number | null} families
 * @param {{density: number | null, ownDensity: number | null, tables: RealmTables}} land
 * @returns {Realm}
 */
export function realmOf(row, families, { density, ownDensity, tables }) {
  const settlement = settlementOf(families, tables.settlements);
  const ownHexes = hexesFor(row.own, ownDensityOf(row.kind, { density, ownDensity }, tables.figures));
  const rest = families === null || row.own === null ? null : Math.max(families - row.own - (settlement?.families ?? 0), 0);
  const under = rest === 0 ? 0 : hexesFor(rest, density);
  const share = shareOf(families ?? 0, row.lowFamilies, families === null ? null : row.highFamilies);
  const land = between(share, row.lowIncome, row.highIncome);
  return {
    kind: row.kind,
    level: row.level ?? "",
    families,
    own: row.own,
    ownHexes,
    hexes: ownHexes === null || under === null ? null : ownHexes + (row.lowVassals ? under : 0),
    settlement,
    strongholdGp: row.strongholdGp,
    incomeGp: land === null ? null : land + (between(share, row.lowUrban, row.highUrban) ?? 0),
  };
}

/**
 * What each vassal of a realm holds: the realm less its ruler's own people, shared evenly (JJ 206).
 * @param {Realm} realm
 * @param {number | null} vassals
 * @returns {number | null}
 */
export function vassalFamilies({ families, own, settlement }, vassals) {
  if (families === null || !vassals) return null;
  return Math.max(Math.round((families - (own ?? 0) - (settlement?.families ?? 0)) / vassals), 0);
}

/**
 * The frontier a domain this far from a city or a large town belongs to (JJ 209); "" where no distance is known.
 * @param {number | null} miles
 * @param {RealmFigures} figures
 */
export function frontierOf(miles, { civilized, borderlands }) {
  if (miles === null || typeof civilized !== "number" || typeof borderlands !== "number") return "";
  if (miles <= civilized) return "civilized";
  return miles <= borderlands ? "borderlands" : "outlands";
}
