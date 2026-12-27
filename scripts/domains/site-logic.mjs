// @ts-check
/**
 * How a construction project is reckoned (RR 174-177), Foundry-free: what its
 * labor comes to, what its workers build and are paid in a day, who must
 * oversee them, and how far some days of work carry it. Every figure is passed
 * in from the imported tables; one not imported leaves blank what reads it.
 */

/** The materials in the page's order. */
export const MATERIALS = Object.freeze(/** @type {const} */ (["crudeWood", "standardWood", "superiorWood", "piledEarth", "rammedEarth", "concrete", "stone", "crudeEarth", "durableEarth", "roughRock", "smoothRock"]));
/** The materials that fall apart where nobody keeps them up. */
const CRUDE = Object.freeze(["crudeWood", "piledEarth", "crudeEarth"]);
/** What is built: the first three stand on a construction site, the rest beside it; the last is the improving of a domain's land. */
export const SITE_KINDS = Object.freeze(/** @type {const} */ (["structure", "wall", "earthwork", "vessel", "vehicle", "engine", "largeTower", "hugeTower", "land"]));
/** The war machines a project may build, by the ids a vehicle's engine is known by. */
export const ENGINE_TYPES = Object.freeze(/** @type {const} */ (["lightBallista", "repeatingBallista", "mediumBallista", "heavyBallista", "harpoonBallista", "lightCatapult", "mediumCatapult", "heavyCatapult", "fireSiphon", "lightTrebuchet", "mediumTrebuchet", "heavyTrebuchet"]));
const ON_SITE = Object.freeze(["structure", "wall", "earthwork"]);
/** The workers the wage page lists, in its order, and the page's own stand-in for a mixed crowd. */
export const WORKERS = Object.freeze(/** @type {const} */ (["typical", "unskilledLaborer", "skilledLaborer", "apprenticeCraftsman", "journeymanCraftsman", "masterCraftsman", "masterCrew", "siegeEngineer", "engineer"]));
/** The ways mud speeds the workers. */
export const MUD_WAYS = Object.freeze(/** @type {const} */ (["mud", "mould"]));

/** @typedef {typeof SITE_KINDS[number]} SiteKind */
/** @typedef {typeof WORKERS[number]} Worker */
/** @typedef {{worker: Worker, count: number, load: number | null, rate: number | null, wage: number | null, until?: number | null}} CrewRow Blank figures are the page's; `rate` and `wage` are gold for one of them in a day, `load` a monstrous worker's normal load in stone, `until` the calendar day they leave. */
/**
 * @typedef {object} Work One construction project as its place keeps it.
 * @property {string} id
 * @property {string} name
 * @property {SiteKind} kind
 * @property {string} engine a type of `ENGINE_TYPES` a war machine is, or none
 * @property {number | null} cost typed, else the design's
 * @property {number | null} volume
 * @property {string} material
 * @property {string} design the name of a row of the page's designs
 * @property {number | null} times typed, else its design's
 * @property {boolean} curved
 * @property {number | null} shp
 * @property {number | null} floor
 * @property {number | null} perimeter
 * @property {number | null} haul how much the labor grows for materials from afar, a percentage
 * @property {number} bought
 * @property {number} scavenged
 * @property {CrewRow[]} crew
 * @property {number} engineers
 * @property {number} siegeEngineers
 * @property {number | null} crewMost a vessel's own largest crew
 * @property {string} mud a way of `MUD_WAYS`, or none
 * @property {number | null} mudDays
 * @property {number} walls
 * @property {number} casts
 * @property {number | null} rate
 * @property {number | null} wages
 * @property {number} done
 * @property {number} spent
 * @property {number} worn
 * @property {number | null} lastAt
 */
/** @typedef {{material: string, name: string, gpPerCf: number | null, lbsPerCf: number | null, damagedAs: string, per: number | null}} MaterialRow */
/** @typedef {Record<string, number | string | null | undefined>} Printed */
/** @typedef {Partial<Record<Worker, {rate: number | null, wage: number | null}>>} Wages gold for one row's worker in a day */
/** @typedef {{materials: MaterialRow[], complexities: {name: string, times: number | null}[], figures: Printed, wages: Wages}} SiteTables */

/** Silver pieces in a gold piece. */
const SILVER_PER_GP = 10;

const numberOf = (/** @type {Printed} */ figures, /** @type {string} */ key) => {
  const { [key]: value } = figures;
  return typeof value === "number" ? value : null;
};
const rounded = (/** @type {number | null} */ figure) => (figure === null ? null : Math.round(figure));
/** A product, blank where any part of it is. */
const product = (/** @type {(number | null)[]} */ ...parts) => (parts.includes(null) ? null : parts.reduce((/** @type {number} */ all, part) => all * (part ?? 0), 1));
const share = (/** @type {number | null} */ percent) => (percent ?? 0) / 100;

/** Whether the project's material must be kept up each day. */
export const isCrude = (/** @type {Work} */ work) => CRUDE.includes(work.material);

/**
 * What the design's volume, material and shape come to (RR 175-176); each blank where a part of it is.
 * @param {Work} work
 * @param {SiteTables} tables
 */
export function designOf(work, { materials, complexities, figures }) {
  const { volume, curved, floor, perimeter, kind } = work;
  const { gpPerCf = null, lbsPerCf = null, per = null } = materials.find(({ material }) => material === work.material) ?? {};
  const lbs = product(volume, lbsPerCf);
  const times = work.times ?? complexities.find(({ name }) => name === work.design)?.times ?? null;
  const complexity = times === null ? null : times + (curved ? numberOf(figures, "curved") ?? 0 : 0);
  const holds = (/** @type {number | null} */ size, /** @type {string} */ key) => {
    const each = numberOf(figures, key);
    return size === null || !each ? null : size / each;
  };
  const room = kind === "wall" ? [holds(perimeter, "wallPer")] : [holds(floor, "floorPer"), holds(perimeter, "perimeterPer")];
  const known = room.filter((size) => size !== null);
  // Excavated ground has no weight, and is as strong as its volume.
  const strength = lbsPerCf === null ? volume : lbs;
  return {
    cost: rounded(product(volume, gpPerCf, complexity)),
    lbs: rounded(lbs),
    shp: strength === null || !per ? null : Math.floor(strength / per),
    units: known.length > 0 ? Math.floor(Math.max(...known) * 10) / 10 : null,
  };
}

/** What the project costs: the figure typed, else its design's. */
export const costOf = (/** @type {Work} */ work, /** @type {SiteTables} */ tables) => work.cost ?? designOf(work, tables).cost;

/**
 * What labor the project takes: its cost, more for a long haul, less for what is bought or scavenged (RR 175).
 * @param {Work} work
 * @param {SiteTables} tables
 * @returns {number | null}
 */
export function laborOf(work, tables) {
  const cost = costOf(work, tables);
  if (cost === null || cost <= 0) return cost;
  const hauled = cost * (1 + share(work.haul));
  return Math.max(0, hauled * (1 - Math.min(work.bought / cost, 1)) - work.scavenged * (numberOf(tables.figures, "scavengedShare") ?? 0));
}

/** How many heads one row's worker stands for: a master's crew is several. */
const headsIn = (/** @type {Worker} */ worker, /** @type {Printed} */ figures) => (worker === "masterCrew" ? 1 + (numberOf(figures, "crewJourneymen") ?? 0) + (numberOf(figures, "crewApprentices") ?? 0) : 1);

/** How many workers' worth of building one monstrous worker does (RR 174). */
function mightOf(/** @type {number | null} */ load, /** @type {Printed} */ figures) {
  const per = numberOf(figures, "loadPer");
  return load === null || !per ? 1 : Math.floor(load / per);
}

/**
 * What each row of workers builds and is paid in a day, before the site's own limits.
 * @param {Work} work
 * @param {SiteTables} tables
 */
export function crewOf({ crew }, { figures, wages }) {
  return crew.map((row) => {
    const page = wages[row.worker] ?? { rate: null, wage: null };
    const might = mightOf(row.load, figures);
    return {
      ...row,
      heads: row.count * headsIn(row.worker, figures),
      might,
      builds: row.count * (row.rate ?? (page.rate ?? 0) * might),
      paid: row.count * (row.wage ?? page.wage ?? 0),
      page,
    };
  });
}

/**
 * The most hands the project has room for (RR 175, 177), null where nothing says.
 * @param {Work} work
 * @param {Printed} figures
 */
export function mostHeads({ kind, crewMost }, figures) {
  if (ON_SITE.includes(kind)) return numberOf(figures, "mostHeads");
  if (kind === "vessel") {
    const least = numberOf(figures, "vesselHeads");
    return least === null ? crewMost : Math.max(least, crewMost ?? 0);
  }
  if (kind === "engine") return numberOf(figures, "engineHeads");
  return kind === "vehicle" ? null : numberOf(figures, `${kind}Heads`);
}

/**
 * How many heads' worth of building a crowd does: those past the site's full
 * number work at a part of their rate (RR 175).
 * @param {Work} work
 * @param {{heads: number, figures: Printed}} crowd
 * @returns {number} the share of the whole crowd's own rate, 1 at the most
 */
function crowdShare({ kind }, { heads, figures }) {
  const [full, slowed] = [numberOf(figures, "fullHeads"), numberOf(figures, "crowdedPct")];
  if (!ON_SITE.includes(kind) || full === null || slowed === null || heads <= full) return 1;
  return (full + (heads - full) * share(slowed)) / heads;
}

/**
 * What the project gains and costs in a day.
 * @param {Work} work
 * @param {SiteTables} tables
 */
export function dayOf(work, tables) {
  const { figures } = tables;
  const crew = crewOf(work, tables);
  const sum = (/** @type {"heads" | "builds" | "paid"} */ key) => crew.reduce((all, { [key]: part }) => all + part, 0);
  const heads = sum("heads");
  const crowd = crowdShare(work, { heads, figures });
  const hands = sum("builds") * crowd;
  const more = work.mud === "" ? 0 : share(numberOf(figures, `${work.mud}Pct`));
  const moved = work.kind === "earthwork" ? work.casts * (numberOf(figures, "moveGp") ?? 0) * (numberOf(figures, "moveTurns") ?? 0) : 0;
  return { heads, crowd, hands, mud: hands * more, magic: work.walls * (numberOf(figures, "wallGp") ?? 0) + moved, paid: sum("paid") };
}

/** Under whom a project of this kind must be built: a war machine's makers need one as a building's do. */
export function supervisionOf(/** @type {Work} */ work, /** @type {SiteTables} */ tables) {
  const cost = costOf(work, tables);
  const [engineer, siege] = [numberOf(tables.figures, "engineerGp"), numberOf(tables.figures, "siegeGp")];
  if (cost === null || engineer === null || siege === null) return null;
  const covered = work.engineers * engineer + work.siegeEngineers * siege;
  return { covered, short: Math.max(0, cost - covered), needed: Math.ceil(Math.max(0, cost - covered) / engineer) };
}

/** @typedef {{days: number, rate: number | null, wages: number | null}} Said How long they work; a blank figure is worked out. */

/**
 * How far some days of work carry the project: the days worked, what is
 * built and what is paid. Work stops on the day it is finished, and mud
 * speeds only the days it lasts.
 * @param {Work} work
 * @param {SiteTables} tables
 * @param {Said} said
 * @returns {{days: number, built: number, paid: number, mudLeft: number | null, finished: boolean, left: number} | null} null where nothing says what the project takes
 */
export function workFor(work, tables, said) {
  const labor = laborOf(work, tables);
  if (labor === null) return null;
  const day = dayOf(work, tables);
  const plain = said.rate ?? day.hands + day.magic;
  const muddy = said.rate ?? plain + day.mud;
  const muds = work.mud === "" ? 0 : work.mudDays ?? said.days;
  const left = Math.max(0, labor - work.done);
  const fast = Math.min(said.days, muds);
  const reach = (/** @type {number} */ days) => Math.min(days, fast) * muddy + Math.max(0, days - fast) * plain;
  let { days } = said;
  if (reach(days) >= left) {
    const soaked = fast * muddy;
    days = left === 0 ? 0 : Math.ceil(left <= soaked ? left / muddy : fast + (left - soaked) / plain);
  }
  const built = Math.min(left, reach(days));
  return {
    days,
    built,
    paid: days * (said.wages ?? day.paid),
    mudLeft: work.mud === "" || work.mudDays === null ? work.mudDays : Math.max(0, work.mudDays - days),
    finished: built >= left,
    left: left - built,
  };
}

/** The rows of workers still there on a calendar day; all of them where no day is known. */
export const crewOn = (/** @type {CrewRow[]} */ crew, /** @type {number | null} */ day) => crew.filter(({ until = null }) => until === null || day === null || until > day);

/**
 * What `workFor` answers from the day last worked on, with every row of workers gone on the day it leaves.
 * @param {Work} work
 * @param {SiteTables} tables
 * @param {Said} said
 * @returns {ReturnType<typeof workFor>}
 */
export function runWork(work, tables, said) {
  const crew = crewOn(work.crew, work.lastAt);
  const leaves = work.lastAt === null ? [] : crew.flatMap(({ until = null }) => (until === null ? [] : [until]));
  const stretch = Math.min(said.days, ...leaves.map((until) => until - (work.lastAt ?? 0)));
  const got = workFor({ ...work, crew }, tables, { ...said, days: stretch });
  if (!got || got.finished || stretch === said.days) return got;
  const then = { ...work, crew, done: work.done + got.built, mudDays: got.mudLeft, mud: got.mudLeft === 0 ? "" : work.mud, lastAt: (work.lastAt ?? 0) + stretch };
  const more = runWork(then, tables, { ...said, days: said.days - stretch });
  return more && { ...more, days: got.days + more.days, built: got.built + more.built, paid: got.paid + more.paid };
}

/** How many days until it is finished as it stands, null where it never is. */
export function daysLeft(/** @type {Work} */ work, /** @type {SiteTables} */ tables) {
  const got = runWork(work, tables, { days: Number.MAX_SAFE_INTEGER, rate: work.rate, wages: work.wages });
  return got?.finished ? got.days : null;
}

/**
 * What crude work costs to keep up for some days, and what the wet ones wear away (RR 176).
 * @param {Work} work
 * @param {Printed} figures
 * @param {{days: number, wet: number}} said
 * @returns {{gp: number, shp: number} | null} null where the volume or the page is blank
 */
export function upkeepOf({ volume }, figures, { days, wet }) {
  const [sp, per, wear] = ["upkeepSp", "upkeepCf", "wearCf"].map((key) => numberOf(figures, key));
  return volume === null || !sp || !per || !wear ? null : { gp: (volume / per) * (sp / SILVER_PER_GP) * days, shp: Math.floor(volume / wear) * wet };
}
