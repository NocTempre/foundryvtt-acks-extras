// @ts-check
/**
 * The reckoning of the power a caster draws from others: a dungeon's monsters
 * who hold an arcane caster for their sovereign (RR 386-388), and a divine
 * caster's congregation and what its worship is spent on (RR 421-422). Pure:
 * every figure is the imported `devotion` table's, handed in, and one that was
 * not read gives null.
 */

/** @typedef {Record<string, number | string | null | undefined>} Figures */
/** @typedef {{kind: string, count: number | null, xp: number | null, lair: boolean, sovereign: boolean}} Den */

const num = (/** @type {Figures} */ figures, /** @type {string} */ key) => {
  const { [key]: value } = figures;
  return typeof value === "number" ? value : null;
};
/** How many whole times a figure goes into an amount, null where it is not read. */
const timesIn = (/** @type {number} */ amount, /** @type {number | null} */ each) => (each === null || each <= 0 ? null : Math.floor(amount / each));
const daysFor = (/** @type {number} */ amount, /** @type {number | null} */ each) => (each === null || each <= 0 ? null : Math.ceil(amount / each));
const times = (/** @type {number | null} */ a, /** @type {number | null} */ b) => (a === null || b === null ? null : a * b);

/* ------------------------- a dungeon and its master ------------------------- */

const lives = (/** @type {Den} */ { kind, count }) => (kind === "monster" || kind === "unique") && (count ?? 0) > 0;

/**
 * What the monsters of a dungeon are worth in experience.
 * @param {readonly Den[]} rooms
 * @returns {{all: number, sworn: number}} `sworn`: those who hold the caster sovereign
 */
export function worthOf(rooms) {
  const xp = (/** @type {readonly Den[]} */ some) => some.filter(lives).reduce((n, room) => n + (room.count ?? 0) * (room.xp ?? 0), 0);
  return { all: xp(rooms), sworn: xp(rooms.filter((room) => room.sovereign)) };
}

/**
 * Whether lairs fill the dungeon's share of rooms.
 * @param {readonly Den[]} rooms
 * @param {Figures} figures
 * @returns {{lairs: number, most: number | null}}
 */
export function fullness(rooms, figures) {
  const [over, under] = String(figures["fullShare"] ?? "").split("/").map(Number);
  const most = over && under ? Math.ceil((rooms.length * over) / under) : null;
  return { lairs: rooms.filter((room) => lives(room) && room.lair).length, most };
}

/** The arcane power a day draws from the monsters sworn to the caster. */
export const drawnADay = (/** @type {number} */ xp, /** @type {Figures} */ figures) => {
  const pct = num(figures, "arcanePct");
  return pct === null ? null : Math.round((xp * pct) / 100);
};

/** What attuning to a dungeon of this area takes: the throw's penalty and the hours of walking it each day. */
export const attuning = (/** @type {number} */ area, /** @type {Figures} */ figures) => ({ penalty: timesIn(area, num(figures, "attuneFeet")), hours: daysFor(area, num(figures, "walkFeet")) });

/* ------------------------- a congregation ------------------------- */

/** How many dice a month's proselytizing throws. */
export const callsOf = (/** @type {number} */ gp, /** @type {Figures} */ figures) => timesIn(gp, num(figures, "callGp"));

/**
 * What a week of worship gives.
 * @param {{count: number, domain: {families: number, rate: number} | null, resident: boolean}} flock `resident`: the congregation lives in the domain, whose other families worship by its morale
 * @param {Figures} figures
 * @returns {{flock: number, domain: number} | null}
 */
export function worshipOf({ count, domain, resident }, figures) {
  const per = num(figures, "flockPer");
  const flock = times(timesIn(count, per), num(figures, "flockGp"));
  const each = num(figures, "flockFamilies");
  if (flock === null || per === null || each === null) return null;
  if (!domain) return { flock, domain: 0 };
  const families = Math.max(0, domain.families - (resident ? Math.floor((count * each) / per) : 0));
  return { flock, domain: Math.floor(families / each) * domain.rate };
}

/** How many leave a congregation nobody tended, by what the die came to for each full measure of it. */
export const straying = (/** @type {number} */ count, /** @type {number} */ thrown, /** @type {Figures} */ figures) => {
  const per = num(figures, "strayPer");
  return per === null ? null : Math.min(count, Math.round((thrown * count) / per));
};

/* ------------------------- what divine power is spent on ------------------------- */

/** An altar of a worth: the days it takes and the square feet it hallows. */
export const altarOf = (/** @type {number} */ gp, /** @type {Figures} */ figures) => ({ days: daysFor(gp, num(figures, "altarDayGp")), feet: times(timesIn(gp, num(figures, "altarGp")), num(figures, "altarFeet")) });

/** A domain's fields: the days a blessing takes and the power it costs. */
export const fieldsOf = (/** @type {number} */ families, /** @type {Figures} */ figures) => ({ days: daysFor(families, num(figures, "fieldFamilies")), gp: times(families, num(figures, "fieldGp")) });
