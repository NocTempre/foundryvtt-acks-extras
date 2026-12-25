// @ts-check
/**
 * A domain's month (RR 338-352, JJ 97-99): what an unset ledger line comes to,
 * the base morale and its parts, the dice that change the population, and the
 * morale roll. Pure module: every printed figure is read from the imported
 * `domain` tables handed in, and a figure they lack is null and changes nothing.
 */

/** @typedef {Record<string, unknown>} Tables  The `domain` document's tables by id. */
/** @typedef {{peasant: number | null, urban: number | null}} Sides  A figure for the peasants and one for the settlements. */
/** @typedef {{id: string, name: string, uuid: string, families: number, investmentGp: number}} Settlement */
/** @typedef {{landValue: number | null, improvement: number | null, families: number, count: number | null, label?: string, revealed?: boolean}} Tract */
/** @typedef {{key: string, value: number, note?: number}} Part  One term of a sum, by its lang key; `note` is a figure its words name. */
/** @typedef {{pop: string, key: string, sign: 1 | -1, formula: string}} GrowthRoll  One throw that changes one population: "peasant" or a settlement's id. */
/** @typedef {{adventured: boolean, administered: boolean, repressGp: number | null, occupiedMonths: number, banditMonths?: number, challenger?: boolean, pillaged: boolean, religion: string, calamity: number | null, investGp: number | null, urbanInvestGp: number | null, blessedGp: number | null, sacred: number | null, sacredMonths: number, growthBands: number | null, oversaw?: boolean, vagaryMorale?: number | null}} MonthInputs  What the Judge says of the month. */

/** The population of the territory, beside the settlements' own ids. */
export const PEASANTS = "peasant";

/** The result of the five that moves morale towards its base; those below it lower morale and those above raise it. */
const TOWARDS_BASE = 3;

/**
 * A figure at a path of the tables, null where any step is missing or it is no number.
 * @param {unknown} table
 * @param {...string} path
 * @returns {number | null}
 */
function at(table, ...path) {
  const got = reach(table, path);
  return typeof got === "number" && Number.isFinite(got) ? got : null;
}

/** A figure at a path of an imported table, null where there is none. */
export const figureAt = at;

/**
 * Whatever stands at a path.
 * @param {unknown} table
 * @param {string[]} path
 * @returns {unknown}
 */
const reach = (table, path) => path.reduce((/** @type {unknown} */ o, key) => (o !== null && typeof o === "object" ? Reflect.get(o, key) : undefined), table);

/**
 * The words at a path, "" where there are none.
 * @param {unknown} table
 * @param {...string} path
 * @returns {string}
 */
function words(table, ...path) {
  const got = reach(table, path);
  return typeof got === "string" ? got : "";
}

/**
 * A table's rows, from the list or the keyed object it is stored as.
 * @param {unknown} table
 * @returns {unknown[]}
 */
function rows(table) {
  const list = reach(table, ["rows"]) ?? table;
  return list !== null && typeof list === "object" ? Object.values(list) : [];
}

/**
 * The row whose band holds `n`: a band open below or above holds everything on that side.
 * @param {unknown} table
 * @param {number} n
 * @param {string[]} [path] where on the row its band stands
 * @returns {unknown}
 */
function banded(table, n, path = []) {
  return rows(table).find((row) => {
    const low = at(row, ...path, "min");
    const high = at(row, ...path, "max");
    return (low !== null || high !== null) && n >= (low ?? -Infinity) && n <= (high ?? Infinity);
  });
}

/**
 * A figure times a count, null where the figure is.
 * @param {number | null} each
 * @param {number} n
 * @returns {number | null}
 */
const times = (each, n) => (each === null ? null : each * n);

/* ------------------------- the ledger's unset lines ------------------------- */

/**
 * What each ledger line comes to from the tables, for the lines the record
 * leaves unset (RR 341, 352); none for a domain with nobody in it. A tract
 * with families and no land value leaves the land line unknown.
 * @param {{classification: string, territory: Tract[], settlements: Settlement[], kind?: string, tables: Tables, blessed?: number}} domain `blessed` is what a consecration adds to every tract's land value
 * @returns {Record<string, Sides>}
 */
export function workedLines({ classification, territory, settlements, kind = "", tables, blessed = 0 }) {
  const peasants = territory.reduce((n, row) => n + row.families, 0);
  const urban = settlements.reduce((n, s) => n + s.families, 0);
  if (peasants + urban === 0) return {};
  const lived = territory.filter((row) => row.families > 0);
  const land = lived.some((row) => row.landValue === null) ? null : lived.reduce((gp, row) => gp + payingFamilies(row, kind, tables) * ((row.landValue ?? 0) + (row.improvement ?? 0) + blessed), 0);
  const most = kind === "transitional" ? at(tables["domainKinds"], kind, "tradeCapGp") ?? Infinity : Infinity;
  const trades = settlements.map((s) => {
    const each = at(banded(tables["settlementRevenue"], s.families, ["families"]), "tradeGp");
    return s.families > 0 ? times(each === null ? null : Math.min(each, most), s.families) : 0;
  });
  /** @type {Record<string, Sides>} */
  const out = {
    land: { peasant: land, urban: null },
    trade: { peasant: null, urban: trades.includes(null) ? null : trades.reduce((/** @type {number} */ sum, gp) => sum + (gp ?? 0), 0) },
  };
  for (const key of ["service", "tax"]) {
    const each = at(tables["revenue"], key, "min");
    out[key] = { peasant: times(each, peasants), urban: times(each, urban) };
  }
  for (const key of ["garrison", "liturgy", "upkeep", "tithe"]) {
    const frontier = key === "garrison" ? at(tables["peace"], "garrison", `${classification}Gp`) : null;
    out[key] = { peasant: times(frontier ?? at(tables["expenses"], key, "min"), peasants), urban: times(at(tables["settlementExpenses"], key, "min"), urban) };
  }
  return out;
}

/**
 * The families a tract's land pays for: a transitional domain's crowded hexes pay less for those past the limit (RR 354).
 * @param {Tract} tract
 * @param {string} kind
 * @param {Tables} tables
 * @returns {number}
 */
function payingFamilies({ families, count }, kind, tables) {
  const perHex = at(tables["domainKinds"], "transitional", "perHex");
  const share = at(tables["domainKinds"], "transitional", "landShare");
  if (kind !== "transitional" || perHex === null || share === null || !count) return families;
  return families - Math.max(0, families - perHex * count) * (1 - share);
}

/**
 * The tribute a realm of this many families owes its liege (RR 344), null with no table.
 * @param {number} families
 * @param {Tables} tables
 * @returns {number | null}
 */
export function tributeOwed(families, tables) {
  const coefficient = at(tables["tribute"], "coefficientGp");
  const exponent = at(tables["tribute"], "exponent");
  const step = at(tables["tribute"], "roundingGp");
  if (coefficient === null || exponent === null) return null;
  const gp = coefficient * families ** exponent;
  return step === null ? Math.round(gp) : Math.round(gp / step) * step;
}

/**
 * The percentage of its vassals' tribute that reaches a ruler with this many (RR 347); all of it with no table.
 * @param {number} vassals
 * @param {Tables} tables
 * @returns {number}
 */
export const tributeShare = (vassals, tables) => at(banded(tables["tributeInefficiency"], vassals), "sharePct") ?? 100;

/* ------------------------- the land ------------------------- */

/**
 * The least a stronghold may be worth to secure the domain's hexes (RR 338), null where a figure is missing.
 * @param {{classification: string, hexes: number, tables: Tables}} domain
 * @returns {number | null}
 */
export function strongholdMinimum({ classification, hexes, tables }) {
  const miles = at(tables["growth"], "limits", "hexMiles");
  const scale = ["hex1", "hex2", "hex3"].find((key) => miles !== null && at(tables["strongholdMinimum"], "hexMiles", key) === miles);
  return scale ? times(at(tables["strongholdMinimum"], classification, scale), hexes) : null;
}

/**
 * The most peasant families the domain's hexes may hold (RR 340), a clanhold's its own (RR 353) and a hand's count to a hex over both (RR 341); null where a figure is missing.
 * @param {{classification: string, hexes: number, kind?: string, perHex?: number | null, tables: Tables}} domain
 * @returns {number | null}
 */
export const growthLimit = ({ classification, hexes, kind = "", perHex = null, tables }) =>
  (hexes > 0 ? times(perHex ?? (kind === "clanhold" ? at(tables["domainKinds"], kind, "perHex") : at(tables["growth"], "limits", classification)), hexes) : null);

/**
 * The most families a settlement's investment lets it hold (RR 351), null for one with none recorded. A clanhold's is held by its peasants instead (RR 353).
 * @param {number} investmentGp
 * @param {Tables} tables
 * @param {{kind: string, peasants: number}} [domain]
 * @returns {number | null}
 */
export function settlementLimit(investmentGp, tables, { kind, peasants } = { kind: "", peasants: 0 }) {
  if (kind === "clanhold") {
    const under = at(tables["domainKinds"], kind, "urbanUnder");
    const share = at(tables["domainKinds"], kind, "urbanPct");
    return under === null || share === null ? null : Math.min(under - 1, Math.floor((peasants * share) / 100));
  }
  const worth = investmentGp * investedShare(kind, tables);
  const reached = rows(tables["settlementInvestment"]).filter((row) => worth >= (at(row, "investmentGp") ?? Infinity));
  return at(reached.at(-1), "maxFamilies");
}

/**
 * What each gold piece invested in a domain of this kind counts for: less in a transitional one (RR 354).
 * @param {string} kind
 * @param {Tables} tables
 * @returns {number}
 */
function investedShare(kind, tables) {
  const each = at(tables["growth"], "investment", "gpPerDie");
  const dear = kind === "transitional" ? at(tables["domainKinds"], kind, "gpPerDie") : null;
  return each === null || dear === null ? 1 : each / dear;
}

/**
 * How many rows along the prestige table a domain grows (RR 340, 353): an elven or dwarven people further down, a clanhold further up.
 * @param {{kind: string, people: string}} domain
 * @param {Tables} tables
 * @returns {number}
 */
export const prestigeShift = ({ kind, people }, tables) =>
  (people === "" ? 0 : at(tables["peopleGrowth"], people) ?? 0) - (kind === "clanhold" ? at(tables["domainKinds"], kind, "growthRows") ?? 0 : 0);

/** The classification each one grows into, in order. */
const NEXT_CLASS = Object.freeze(/** @type {Record<string, string>} */ ({ outlands: "borderlands", borderlands: "civilized" }));

/**
 * The classification a domain has earned by a month's end (RR 340, 354), and the way it did; null where it stays as it is.
 * @param {{classification: string, kind: string, families: number, hexes: number, morale: number, townByRoad: boolean, cityMiles: number | null, settled: boolean, tables: Tables}} domain
 * @returns {{to: string, way: "road" | "spread" | "city"} | null}
 */
export function classEarned({ classification, kind, families, hexes, morale, townByRoad, cityMiles, settled, tables }) {
  const to = NEXT_CLASS[classification];
  const asks = tables["classAdvance"];
  if (!to || kind === "clanhold" || !asks) return null;
  const least = (/** @type {string} */ key) => at(asks, `${to}${key}`) ?? Infinity;
  const near = (/** @type {number | null} */ miles) => cityMiles !== null && miles !== null && cityMiles <= miles;
  if (kind === "transitional" && !near(at(tables["domainKinds"], kind, `${to}Miles`))) return null;
  if (townByRoad && families >= least("Families") && morale >= least("Morale")) return { to, way: "road" };
  if (hexes >= least("Hexes") && families >= least("Spread") && morale >= least("SpreadMorale")) return { to, way: "spread" };
  return settled && near(at(asks, `${to}CityMiles`)) ? { to, way: "city" } : null;
}

/**
 * The dice of the families who come with a ruler's followers (RR 339): the classification's for each hex, times its multiplier; "" with no table.
 * @param {{classification: string, hexes: number, tables: Tables}} domain
 * @returns {string}
 */
export function followerDice({ classification, hexes, tables }) {
  const table = tables["followerFamilies"];
  const { count = "", die = "", plus = "0" } = /^(?<count>\d+)d(?<die>\d+)(?:\s*\+\s*(?<plus>\d+))?$/u.exec(words(table, `${classification}Dice`))?.groups ?? {};
  if (!die || hexes < 1) return "";
  const more = Number(plus) * hexes;
  return `(${Number(count) * hexes}d${die}${more > 0 ? ` + ${more}` : ""}) * ${at(table, `${classification}Times`) ?? 1}`;
}

/**
 * The days administering a domain takes (RR 352), null with no table.
 * @param {{hexes: number, vassals: number, marketClass: number | null, tables: Tables}} domain
 * @returns {number | null}
 */
export function administerDays({ hexes, vassals, marketClass, tables }) {
  const perDay = at(tables["rulerWork"], "administer", "perDay");
  const under = at(tables["rulerWork"], "administer", "classesUnder");
  return perDay === null || under === null ? null : (hexes + vassals + (marketClass === null ? 0 : under - marketClass)) / perDay;
}

/**
 * The market class a settlement's families make (RR 352), null with no table.
 * @param {number} families
 * @param {Tables} tables
 * @returns {number | null}
 */
export const classOfFamilies = (families, tables) => at(banded(tables["settlementRevenue"], families, ["families"]), "marketClass");

/* ------------------------- morale ------------------------- */

/**
 * The modifier of a ruler's level against the domain's income (RR 348), null with no table.
 * @param {number} level
 * @param {number} income
 * @param {Tables} tables
 * @returns {number | null}
 */
function personalAuthority(level, income, tables) {
  const table = tables["personalAuthority"];
  /** @type {unknown} */
  const lows = reach(table, ["incomeLow", "byIncome"]);
  if (!Array.isArray(lows)) return null;
  // The first band prints its ceiling alone; every later figure opens its band.
  const band = income <= Number(lows[0]) ? 0 : lows.findLastIndex((low, i) => i > 0 && income >= Number(low));
  const highest = Math.max(...Object.keys(table ?? {}).map((key) => Number(/^level(?<n>\d+)$/u.exec(key)?.groups?.["n"] ?? 0)));
  return at(table, `level${Math.min(Math.max(0, level), highest)}`, "byIncome", String(Math.max(0, band)));
}

/**
 * The least level whose personal authority reaches a figure against an income, null with no table or none that does.
 * @param {number} income
 * @param {number | null} wanted
 * @param {Tables} tables
 * @returns {number | null}
 */
export function levelOfAuthority(income, wanted, tables) {
  const levels = Object.keys(tables["personalAuthority"] ?? {}).flatMap((key) => /^level(?<n>\d+)$/u.exec(key)?.groups?.["n"] ?? []).map(Number).toSorted((a, b) => a - b);
  return wanted === null ? null : levels.find((level) => (personalAuthority(level, income, tables) ?? -Infinity) >= wanted) ?? null;
}

/**
 * The least level at which a challenger's personal authority reaches what the page gives them (RR 350), null with no table.
 * @param {number} income
 * @param {Tables} tables
 * @returns {number | null}
 */
export const challengerLevel = (income, tables) => levelOfAuthority(income, at(tables["moraleEffects"], "lower", "challengerAuthority"), tables);

/** Which printed row a ruler's alignment against the domain's reads (RR 347), by `ruler>domain`. */
const FAITH_ROWS = Object.freeze(/** @type {Record<string, string>} */ ({
  "neutral>chaotic": "neutralRulerChaoticDomain",
  "lawful>chaotic": "lawfulRulerChaoticDomain",
  "lawful>neutral": "partisanRulerNeutralDomain",
  "chaotic>neutral": "partisanRulerNeutralDomain",
  "neutral>lawful": "neutralRulerLawfulDomain",
  "chaotic>lawful": "chaoticRulerLawfulDomain",
}));

/**
 * The base morale's parts (RR 347-348). A part whose figure is not imported, or that does not apply, is left out; `level` is null with no ruler to read.
 * @param {{level: number | null, cha: number, leadership: boolean, rulerAlignment: string, alignment: string, classification: string, income: number, garrisonPer: number | null, strongholdGp: number, minimumGp: number | null, tables: Tables}} domain
 * @returns {Part[]}
 */
export function baseMoraleParts({ level, cha, leadership, rulerAlignment, alignment, classification, income, garrisonPer, strongholdGp, minimumGp, tables }) {
  const list = tables["baseMoraleModifiers"];
  const bands = reach(tables["peace"], ["stronghold"]);
  /** @type {[string, number | null][]} */
  const parts = [["authority", level === null ? null : personalAuthority(level, income, tables)], ["charisma", cha]];
  if (leadership) parts.push(["leadership", at(list, "leadership", "0")]);
  if (minimumGp !== null && strongholdGp < minimumGp) parts.push(["stronghold", at(bands, strongholdBand(strongholdGp / minimumGp, bands))]);
  parts.push([classification, at(list, classification, "0")]);
  const ordinary = at(tables["expenses"], "garrison", "min");
  if (garrisonPer !== null && ordinary !== null) parts.push(["troops", troopsBonus(classification, garrisonPer - ordinary, bands)]);
  const faith = alignment && rulerAlignment ? FAITH_ROWS[`${rulerAlignment}>${alignment}`] : undefined;
  if (faith) parts.push(["faith", at(list, faith, "0")]);
  return parts.flatMap(([key, value]) => (value === null || value === 0 ? [] : [{ key, value }]));
}

/**
 * Which band a stronghold short of its minimum falls in.
 * @param {number} share
 * @param {unknown} bands
 * @returns {string}
 */
function strongholdBand(share, bands) {
  if (share >= (at(bands, "band1Fraction") ?? 0)) return "band1";
  return share >= (at(bands, "band2Fraction") ?? 0) ? "band2" : "band3";
}

/**
 * What troops beyond the ordinary garrison are worth on a frontier.
 * @param {string} classification
 * @param {number} extra  gold per peasant family beyond the ordinary garrison
 * @param {unknown} bands
 * @returns {number | null}
 */
function troopsBonus(classification, extra, bands) {
  const steps = { borderlands: ["borderlandsTroops"], outlands: ["outlandsTroops2", "outlandsTroops1"] }[classification] ?? [];
  const reached = steps.find((key) => extra >= (at(bands, `${key}Gp`) ?? Infinity));
  return reached ? at(bands, reached) : null;
}

/**
 * The month's modifiers to the morale roll (RR 349), each full gold piece per
 * family counting. `spent` is each expense or tax per family, null where unknown.
 * @param {MonthInputs} inputs
 * @param {{garrison: number | null, liturgy: number | null, tax: number | null, tithe: number | null}} spent
 * @param {Tables} tables
 * @returns {Part[]}
 */
export function moraleModifiers(inputs, spent, tables) {
  const m = reach(tables["moraleRoll"], ["monthly"]);
  /** @type {[string, number | null][]} */
  const parts = [["garrison", perGp(spent.garrison, null, null, at(m, "garrisonShortGp"), at(m, "garrisonShort"))]];
  const bandits = inputs.banditMonths ?? 0;
  const held = Math.max(inputs.occupiedMonths, bandits);
  // Bandits count as an army in the domain, and a challenger nobody meets pillages it (RR 351).
  if (inputs.pillaged || inputs.challenger) parts.push([inputs.pillaged ? "pillaged" : "challenger", at(m, "pillaged")]);
  else if (held > 1) parts.push([bandits > inputs.occupiedMonths ? "banditry" : "occupied", occupation(held, tables)]);
  parts.push(["repressed", repression(inputs.repressGp ?? 0, m)]);
  for (const key of /** @type {const} */ (["liturgy", "tax"])) parts.push([key, perGp(spent[key], at(m, `${key}AboveGp`), at(m, `${key}Above`), at(m, `${key}BelowGp`), at(m, `${key}Below`))]);
  if (spent.tithe !== null && spent.tithe <= 0) parts.push(["tithe", at(m, "tithesUnpaid")]);
  if (inputs.religion === "introduced") parts.push(["introduced", at(m, "worshipIntroduced")]);
  if (inputs.religion === "maintained") parts.push(["maintained", at(m, "worshipMaintained")]);
  if (inputs.administered) parts.push(["administered", at(m, "administered")]);
  parts.push(["calamity", inputs.calamity], ["vagary", inputs.vagaryMorale ?? null]);
  return parts.flatMap(([key, value]) => (value === null || value === 0 ? [] : [{ key, value }]));
}

/**
 * What a rate above or below its ordinary figure is worth, by the full gold piece.
 * @param {number | null} rate
 * @param {number | null} above
 * @param {number | null} aboveEach
 * @param {number | null} below
 * @param {number | null} belowEach
 * @returns {number | null}
 */
function perGp(rate, above, aboveEach, below, belowEach) {
  if (rate === null) return null;
  if (above !== null && rate > above) return times(aboveEach, Math.floor(rate - above));
  if (below !== null && rate < below) return times(belowEach, Math.floor(below - rate));
  return null;
}

/**
 * The occupation's penalty: none the first month, then deeper each month to its limit.
 * @param {number} months
 * @param {Tables} tables
 * @returns {number | null}
 */
function occupation(months, tables) {
  const each = at(tables["peace"], "occupation", "perMonth");
  return each === null ? null : Math.max(each * (months - 1), at(tables["peace"], "occupation", "max") ?? -Infinity);
}

/**
 * What troops repressing the domain are worth, by the gold per family they cost.
 * @param {number} gp
 * @param {unknown} monthly
 * @returns {number | null}
 */
function repression(gp, monthly) {
  const second = at(monthly, "repress2Gp");
  if (second !== null && gp >= second) return (at(monthly, "repress2") ?? 0) + Math.floor(gp - second) * (at(monthly, "repressPerGp") ?? 0);
  return gp >= (at(monthly, "repress1Gp") ?? Infinity) ? at(monthly, "repress1") : null;
}

/**
 * The morale a roll leaves (RR 348-349), null with no table. A natural extreme
 * wins over the total, and a repressed domain rises no higher than its limit.
 * @param {{natural: number, modifier: number, current: number, base: number, repressed: boolean, tables: Tables}} roll
 * @returns {number | null}
 */
export function moraleAfter({ natural, modifier, current, base, repressed, tables }) {
  const result = reach(tables["moraleRoll"], ["result"]);
  /** @type {unknown} */
  const bands = reach(result, ["bands"]);
  if (!Array.isArray(bands)) return null;
  const total = natural + modifier;
  const rung = bands.findIndex((band) => total >= (at(band, "min") ?? -Infinity) && total <= (at(band, "max") ?? Infinity)) + 1;
  const shift = at(result, `shift${rung}`) ?? 0;
  let next = current;
  if (natural <= (at(result, "naturalLow") ?? -Infinity)) next -= at(result, "naturalLowShift") ?? 0;
  else if (natural >= (at(result, "naturalHigh") ?? Infinity)) next += at(result, "naturalHighShift") ?? 0;
  else if (rung < TOWARDS_BASE) next -= shift;
  else if (rung === TOWARDS_BASE) next += Math.sign(base - current) * Math.min(shift, Math.abs(base - current));
  else next += shift;
  const capped = repressed ? Math.min(next, at(tables["peace"], "occupation", "repressionCap") ?? Infinity) : next;
  return withinMorale(capped, tables);
}

/**
 * A current morale kept between the lowest and the highest there is (RR 348).
 * @param {number} score
 * @param {Tables} tables
 * @returns {number}
 */
export function withinMorale(score, tables) {
  const result = reach(tables["moraleRoll"], ["result"]);
  return Math.min(at(result, "ceiling") ?? Infinity, Math.max(at(result, "floor") ?? -Infinity, score));
}

/**
 * The rung a morale score stands on, 1 the lowest, and the word printed for it.
 * @param {number} score
 * @param {Tables} tables
 * @returns {{rung: number, level: string}}
 */
export function moraleRung(score, tables) {
  const all = rows(tables["moraleLevels"]);
  const i = all.findIndex((row) => at(row, "score") === score);
  return { rung: i + 1, level: words(all[i], "level") };
}

/**
 * The morale levels (RR 350), the lowest first; none where they are not imported.
 * @param {Tables} tables
 * @returns {{score: number, level: string}[]}
 */
export function moraleSteps(tables) {
  return rows(tables["moraleLevels"]).flatMap((row) => {
    const score = at(row, "score");
    return score === null ? [] : [{ score, level: words(row, "level") }];
  }).toSorted((a, b) => a.score - b.score);
}

/**
 * The share of land, service, tax and trade revenue bandits cost at a rung (RR 350).
 * @param {number} rung
 * @param {Tables} tables
 * @returns {number}
 */
export function banditShare(rung, tables) {
  const lower = reach(tables["moraleEffects"], ["lower"]);
  const each = at(lower, `familiesPerBanditRung${rung}`);
  if (each !== null && each > 0) return 1 / each;
  return Math.min(1, at(lower, `banditsPerFamilyRung${rung}`) ?? 0);
}

/** @typedef {{share: number, mayLevy: boolean, levyMorale: number, recruit: number, vassal: number, spies: number, challengerPct: number}} MoraleEffects */

/**
 * What a rung does beside its coin and its growth (RR 350-351): the share of families turned bandit, whether troops may
 * be levied and at what morale, the modifiers of recruitment, of vassals' loyalty and of spies, and each month's chance of a challenger.
 * @param {number} rung
 * @param {Tables} tables
 * @returns {MoraleEffects}
 */
export function moraleEffects(rung, tables) {
  const said = (/** @type {string} */ key) => ["lower", "upper"].map((half) => at(tables["moraleEffects"], half, `${key}Rung${rung}`)).find((n) => n !== null) ?? 0;
  const share = banditShare(rung, tables);
  return { share, mayLevy: share === 0, levyMorale: said("levyMorale"), recruit: said("recruit"), vassal: said("vassal"), spies: said("spy"), challengerPct: said("challenger") };
}

/* ------------------------- growth ------------------------- */

/**
 * A die or dice thrown so many times over, in Foundry's own words; "" for none.
 * @param {string} dice
 * @param {number} n
 * @returns {string}
 */
function timesDice(dice, n) {
  const { count = "", rest = "" } = /^(?<count>\d+)(?<rest>d\d+x?)$/u.exec(dice)?.groups ?? {};
  return rest && n > 0 ? `${Number(count) * n}${rest}` : "";
}

/**
 * The throws that change each population this month (RR 339-340, 350-351): the
 * gain and the loss every population makes, a prestige gain for a ruler who
 * adventured, what investment draws, and the morale's own gain or loss.
 * @param {{families: number, settlements: Settlement[], inputs: MonthInputs, rung: number, revenue: number, kind?: string, bands?: number, tables: Tables}} domain `bands` is how far along the prestige table it grows
 * @returns {GrowthRoll[]}
 */
export function growthRolls({ families, settlements, inputs, rung, revenue, kind = "", bands = 0, tables }) {
  const growth = tables["growth"];
  const per = at(growth, "limits", "perFamilies") ?? 0;
  // The lowest rung is in revolt: nobody comes.
  const rises = rung !== 1;
  const effects = tables["moraleEffects"];
  // A clanhold's settlements draw nobody by investment.
  const town = kind === "clanhold" ? null : largest(settlements);
  const share = investedShare(kind, tables);
  const extra = inputs.oversaw ? at(tables["rulerWork"], "oversee", "perDie") ?? 0 : 0;
  return [{ id: PEASANTS, families, invested: inputs.investGp ?? 0 }, ...settlements.map((s) => ({ id: s.id, families: s.families, invested: s === town ? inputs.urbanInvestGp ?? 0 : 0 }))].flatMap((pop) => {
    const thousands = per > 0 ? Math.ceil(pop.families / per) : 0;
    const invested = investedDice(pop.invested, revenue, growth, share);
    const drawn = timesDice(words(growth, "investment", "die"), invested);
    /** @type {[string, 1 | -1, string][]} */
    const throws = [
      ["increase", 1, rises ? timesDice(words(growth, "limits", "die"), thousands) : ""],
      ["decrease", -1, timesDice(words(growth, "limits", "die"), thousands)],
      ["prestige", 1, rises && inputs.adventured ? prestigeDice(pop.families, inputs.growthBands ?? bands, tables) : ""],
      ["investment", 1, rises && drawn ? `${drawn}${extra > 0 ? ` + ${extra * invested}` : ""}` : ""],
      ["moraleGain", 1, timesDice(words(effects, "upper", `growthDiceRung${rung}`), thousands)],
      ["moraleLoss", -1, timesDice(words(effects, "lower", `lossDiceRung${rung}`), thousands)],
    ];
    return throws.flatMap(([key, sign, formula]) => (formula ? [{ pop: pop.id, key, sign, formula }] : []));
  });
}

/**
 * How many times over an investment's dice are thrown: by each full step of the
 * gold spent, counting no more than the month allows.
 * @param {number} spent
 * @param {number} revenue
 * @param {unknown} growth
 * @param {number} share what each gold piece counts for
 * @returns {number}
 */
function investedDice(spent, revenue, growth, share) {
  const each = at(growth, "investment", "gpPerDie");
  const most = Math.max(revenue, at(growth, "investment", "capFloorGp") ?? Infinity);
  return each === null || each <= 0 ? 0 : Math.floor((Math.min(spent, most) * share) / each);
}

/**
 * The dice a population of this size draws by its ruler's deeds, read `bands` bands further up.
 * @param {number} families
 * @param {number} bands
 * @param {Tables} tables
 * @returns {string}
 */
function prestigeDice(families, bands, tables) {
  const all = rows(tables["prestigeImmigration"]);
  const i = all.indexOf(banded(tables["prestigeImmigration"], Math.max(1, families)));
  return i === -1 ? "" : words(all[Math.min(all.length - 1, Math.max(0, i + bands))], "dice");
}

/**
 * The settlement an urban investment goes to: the largest.
 * @param {Settlement[]} settlements
 * @returns {Settlement | null}
 */
export const largest = (settlements) => settlements.reduce((/** @type {Settlement | null} */ best, s) => (best === null || s.families > best.families ? s : best), null);

/**
 * A population's change held to what it may lose and to its limit: nobody is
 * sent away from a population already over it.
 * @param {number} change
 * @param {number} families
 * @param {number | null} limit
 * @returns {number}
 */
export function heldChange(change, families, limit) {
  const lost = Math.max(-families, change);
  return limit === null ? lost : Math.min(lost, Math.max(0, limit - families));
}

/**
 * A change in families shared over the tracts by the families each holds (evenly
 * where none holds any), whole families, the odd ones to the largest shares.
 * @param {number} change
 * @param {number[]} families
 * @returns {number[]} each tract's families after
 */
export function sharedOut(change, families) {
  const total = families.reduce((a, b) => a + b, 0);
  const shares = families.map((n) => (total > 0 ? (change * n) / total : change / families.length));
  const whole = shares.map((n) => Math.trunc(n));
  let left = change - whole.reduce((a, b) => a + b, 0);
  const order = shares.map((n, i) => ({ i, odd: Math.abs(n - Math.trunc(n)) })).toSorted((a, b) => b.odd - a.odd || a.i - b.i);
  for (const { i } of order) {
    if (left === 0) break;
    const step = Math.sign(left);
    whole[i] = (whole[i] ?? 0) + step;
    left -= step;
  }
  return families.map((n, i) => n + (whole[i] ?? 0));
}
