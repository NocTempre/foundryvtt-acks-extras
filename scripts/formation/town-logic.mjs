// @ts-check
/**
 * How a settlement is constructed (JJ pp. 213-221), Foundry-free: how much
 * ground it covers, who of note lives there by class and level, and what its
 * docks, bank, amphitheater, guild, temple and library hold. Every figure is
 * passed in from the imported tables; one not imported leaves blank what reads it.
 */

/** The classes of character a roster counts, in the page's order. */
export const TOWN_CLASSES = Object.freeze(/** @type {const} */ (["fighter", "crusader", "thief", "mage", "explorer", "venturer"]));
/** The shapes a settlement is drawn in, each with its own reach. */
export const TOWN_SHAPES = Object.freeze(/** @type {const} */ (["circular", "linear", "rectangular"]));
/** What a settlement holds, in the order the tab lists it. */
export const TOWN_FIGURES = Object.freeze(/** @type {const} */ (["acres", "seats", "stories", "arenaGp", "moorage", "loan", "venture", "deposit", "members", "boss", "syndicate", "guild", "treasury", "temple", "templeTreasury", "tower", "library", "spells"]));

/** @typedef {typeof TOWN_CLASSES[number]} TownClass */
/** @typedef {typeof TOWN_SHAPES[number]} TownShape */
/** @typedef {typeof TOWN_FIGURES[number]} TownFigure */
/** @typedef {{level: number} & Record<TownClass, number>} RosterRow */
/** @typedef {Record<TownFigure, number | null>} TownFigures */
/** @typedef {{families: number, name: string, density: number | null} & Record<TownShape, string>} SizeRow */
/** @typedef {{marketClass: number, families: number | null, moorage: number | null, loan: number | null, venture: number | null, deposit: number | null, members: number | null, boss: number | null, syndicate: number | null, guild?: number | null, treasury: number | null}} MarketRow */
/** @typedef {Record<string, number | string | null | undefined>} Printed */
/** @typedef {{rosters: (RosterRow & {marketClass: number})[], sizes: SizeRow[], markets: MarketRow[], figures: Printed}} TownTables */

const numberOf = (/** @type {Printed} */ figures, /** @type {string} */ key) => {
  const { [key]: value } = figures;
  return typeof value === "number" ? value : null;
};

/**
 * A product, blank where any part of it is.
 * @param {(number | null | undefined)[]} parts
 */
const product = (...parts) => (parts.every((part) => typeof part === "number") ? Math.round(parts.reduce((all, part) => all * part, 1)) : null);

/** How large a settlement of these families is, null where the page is not read. */
export const sizeOf = (/** @type {SizeRow[]} */ sizes, /** @type {number} */ families) => sizes.findLast((row) => families >= row.families) ?? null;

/**
 * Who lives in a settlement, the page's roster for its class scaled to its families (JJ 214).
 * One or more is rounded; less than one is a chance of one.
 * @param {TownTables} tables
 * @param {{families: number, marketClass: number}} town
 * @returns {{level: number, cells: {key: TownClass, count: number, chance: number}[]}[]}
 */
export function rosterOf({ rosters, markets }, { families, marketClass }) {
  const printed = markets.find((row) => row.marketClass === marketClass)?.families;
  const scale = printed ? families / printed : 1;
  return rosters.filter((row) => row.marketClass === marketClass).map((row) => ({
    level: row.level,
    cells: TOWN_CLASSES.map((key) => {
      const likely = row[key] * scale;
      return likely >= 1 ? { key, count: Math.round(likely), chance: 0 } : { key, count: 0, chance: Math.round(likely * 100) };
    }),
  }));
}

/**
 * How many an amphitheater of this settlement seats (JJ 217); null where it has none or the page is not read.
 * @param {Printed} figures
 * @param {{families: number, marketClass: number}} town
 */
function seatsOf(figures, { families, marketClass }) {
  /** @type {Partial<Record<number, string>>} */
  const bands = { 1: "huge", 2: "large", 3: "middle", 4: "small" };
  const { [marketClass]: band } = bands;
  if (!band) return null;
  const each = numberOf(figures, `${band}Each`);
  if (each === null) return null;
  const over = Math.max(families - (numberOf(figures, `${band}Over`) ?? 0), 0);
  return (numberOf(figures, `${band}Base`) ?? 0) + each * Math.floor(over / (numberOf(figures, `${band}Per`) ?? 1));
}

/**
 * What the class alone says: its docks and its bank by the share, its guild as printed.
 * @param {TownTables["markets"][number] | undefined} row
 * @param {number} share
 */
const marketOf = (row, share) => ({
  moorage: product(row?.moorage, share),
  loan: product(row?.loan, share),
  venture: product(row?.venture, share),
  deposit: product(row?.deposit, share),
  members: row?.members ?? null,
  boss: row?.boss ?? null,
  syndicate: row?.syndicate ?? null,
  guild: row?.guild ?? null,
  treasury: row?.treasury ?? null,
});

/**
 * What the settlement holds. A market of the largest class holds its docks and its bank over for each so many families.
 * @param {TownTables} tables
 * @param {{families: number, marketClass: number, templeWages: number | null, towerWages: number | null, treasury: number | null}} town `treasury` the temple's, already thrown
 * @returns {TownFigures}
 */
export function figuresOf({ sizes, markets, figures }, { families, marketClass, templeWages, towerWages, treasury }) {
  const row = markets.find((one) => one.marketClass === marketClass);
  const per = numberOf(figures, "per");
  const share = marketClass === 1 && per ? families / per : 1;
  const seats = seatsOf(figures, { families, marketClass });
  const density = sizeOf(sizes, families)?.density;
  const storySeats = numberOf(figures, "storySeats");
  const base = numberOf(figures, "spellBase");
  const facility = numberOf(figures, "facility");
  return {
    acres: density ? Math.max(Math.round(families / density), 1) : null,
    seats,
    stories: seats === null || !storySeats ? null : 1 + Math.floor(seats / storySeats),
    arenaGp: product(seats, numberOf(figures, "seatGp")),
    ...marketOf(row, share),
    temple: product(templeWages, facility),
    templeTreasury: treasury === null ? null : Math.round(treasury),
    tower: product(towerWages, facility),
    library: product(families, numberOf(figures, "bookGp")),
    spells: base === null ? null : base - marketClass,
  };
}

/**
 * What everyone of a class earns in a month.
 * @param {RosterRow[]} roster
 * @param {TownClass} key
 * @param {(level: number) => number} wageOf
 */
export const wagesOf = (roster, key, wageOf) => roster.reduce((sum, row) => sum + row[key] * wageOf(row.level), 0);

/** How many of each class a roster comes to. */
export const totalsOf = (/** @type {RosterRow[]} */ roster) => TOWN_CLASSES.map((key) => ({ key, total: roster.reduce((sum, row) => sum + row[key], 0) }));
