// @ts-check
/**
 * A skirmish between platoons on a map, one token to a body (SKS 2-8): which
 * scale a fight is fought at, the ground a formation covers, what an order
 * costs, and what an attack of a whole platoon does. Pure: every figure is a
 * row of the imported `skirmish` tables, handed in; one not read stops only
 * what is worked from it.
 */

/** @typedef {{id: string, sideFeet: number | null, behindFeet: number | null, frontFeet: number | null, depthFeet: number | null, abreast: number | null, abreastPer: number | null, ranks: number | null, ranksPer: number | null}} Formation */
/** @typedef {{id: string, counts: number | null, most: number | null, felled: number | null}} Size */
/** @typedef {Record<string, number | string | null | undefined>} Figures */
/** @typedef {{formations: Formation[], sizes: Size[], figures: Figures}} Tables */
/** @typedef {{men: number | null, whole: number | null, size: string, formation: string}} Body what the arithmetic reads of a platoon */
/** @typedef {{x: number, y: number}} Point */
/** @typedef {"combat" | "skirmish" | "battle"} Scale */

/** The formations a platoon may take, in the article's order. */
export const FORMATIONS = Object.freeze(["irregularFoot", "looseFoot", "formedFoot", "phalanxFoot", "irregularMounted", "looseMounted", "formedMounted", "flyer"]);
/** The sizes of body the article counts by. */
export const SIZES = Object.freeze(["man", "large", "huge"]);

/** What a platoon does with its feet, and then with its hands. */
export const MOVES = Object.freeze(["hold", "march", "charge", "withdraw", "retreat"]);
export const ACTS = Object.freeze(["attack", "defend", "ready", "cast"]);

/** The state of a platoon whose morale throw came to fighting on to the death: it throws no more (RR 307). */
export const STEADFAST = "steadfast";

const IRREGULAR = new Set(["irregularFoot", "irregularMounted"]);
const NIMBLE = new Set(["looseFoot", "looseMounted", "flyer"]);
const MOUNTED = new Set(["irregularMounted", "looseMounted", "formedMounted"]);
/** Who fights a second time by changing ranks, and who by reaching over the first with long weapons. */
const ROTATES = new Set(["looseFoot", "looseMounted", "formedFoot", "irregularFoot"]);
const REACHES = new Set(["formedFoot", "phalanxFoot", "formedMounted"]);

const FEET_PER_SQUARE = 5;
/** The part of a square its middle lies at, and what a division may be out by. */
const HALF = 0.5;
const SLIP = 1e-6;
const CIRCLE = 360;

/**
 * A figure of the article, null where it was not read.
 * @param {Figures} figures
 * @param {string} key
 */
export const read = (figures, key) => (typeof figures[key] === "number" ? figures[key] : null);

export const irregular = (/** @type {string} */ formation) => IRREGULAR.has(formation);
export const nimble = (/** @type {string} */ formation) => NIMBLE.has(formation);

/** Whether two formations are of a kind, foot or mounted; a flyer is of neither. */
export const pictureOf = (/** @type {string} */ formation) => {
  if (MOUNTED.has(formation)) return "mounted";
  return formation === "flyer" ? "" : "foot";
};

/**
 * What a hired troop type fights as, before a hand says otherwise: a choice of the module's, no line of the article.
 * @param {{type?: string, mounted?: boolean}} troop
 */
export function formationFor({ type = "", mounted = false }) {
  if (/heavyCavalry|mediumCavalry|cataphract/u.test(type)) return "formedMounted";
  if (/infantry/iu.test(type)) return type === "heavyInfantry" ? "formedFoot" : "looseFoot";
  if (/cavalry|horse|camel|mounted/iu.test(type)) return "looseMounted";
  if (/bowman|slinger/iu.test(type)) return "looseFoot";
  return mounted ? "irregularMounted" : "irregularFoot";
}

/* ------------------------- the scale ------------------------- */

/**
 * How many combatants a side counts for: its heroes one each, its troops by their size.
 * @param {Body[]} platoons
 * @param {number} heroes
 * @param {Size[]} sizes
 */
export const countOf = (platoons, heroes, sizes) => heroes + platoons.reduce((sum, { men, size }) => sum + (men ?? 0) * (sizes.find(({ id }) => id === size)?.counts ?? 1), 0);

/**
 * The scale a fight picks for itself, null while the threshold is not read.
 * @param {{counted: number, platoons: [number, number], from: number | null, battleFrom: number | null}} fight `platoons` how many each side has
 * @returns {Scale | null}
 */
export function scaleFor({ counted, platoons, from, battleFrom }) {
  if (battleFrom !== null && Math.min(...platoons) >= battleFrom) return "battle";
  if (from === null) return null;
  return counted >= from && Math.max(...platoons) > 0 ? "skirmish" : "combat";
}

/* ------------------------- the ground ------------------------- */

/**
 * How a platoon stands: how many abreast and how far apart, in feet. A formation the article gives no ground stands on squares of its own bodies.
 * @param {Formation | undefined} row
 * @param {Body} body
 * @param {number} bodyFeet the side of one body's square
 */
export function gridOf(row, { men, whole }, bodyFeet = FEET_PER_SQUARE) {
  const full = Math.max(1, whole ?? men ?? 1);
  if (!row?.frontFeet || !row.depthFeet || !row.abreastPer) {
    const across = Math.ceil(Math.sqrt(full));
    return { across, file: bodyFeet, rank: bodyFeet, front: across * bodyFeet, depth: Math.ceil(full / across) * bodyFeet };
  }
  const rank = row.ranksPer ? row.ranksPer / Math.max(1, row.ranks ?? 1) : row.abreastPer;
  const deep = Math.max(1, Math.floor(row.depthFeet / rank + SLIP));
  const across = Math.max(1, Math.ceil(full / deep));
  return { across, file: row.frontFeet / across, rank, front: row.frontFeet, depth: Math.max(row.depthFeet, 0) };
}

/** @typedef {ReturnType<typeof gridOf>} Ground */

/**
 * Where the bodies stand, in feet from the middle of the front edge: x to the platoon's right, y behind it. The standard-bearer's place in the front rank is its middle one.
 * @param {Ground} ground
 * @param {number} men
 * @returns {Point[]} the middle of each body's place, front rank first
 */
export const placesOf = ({ across, file, rank, front }, men) => Array.from({ length: men }, (_, at) => ({ x: file * ((at % across) + HALF) - front / 2, y: rank * (Math.floor(at / across) + HALF) }));

const RADIANS = (2 * Math.PI) / CIRCLE;

/**
 * A place of a formation on the map. Foundry's rotation 0 faces south, so a platoon facing that way has its rear to the north.
 * @param {Point} standard the middle of the front edge, in pixels
 * @param {number} rotation
 * @param {Point} place in feet
 * @param {number} pixels to a foot
 * @returns {Point}
 */
export function onMap({ x, y }, rotation, place, pixels) {
  const [sin, cos] = [Math.sin(rotation * RADIANS), Math.cos(rotation * RADIANS)];
  const [right, back] = [place.x * pixels, place.y * pixels];
  return { x: x - right * cos + back * sin, y: y - right * sin - back * cos };
}

/** The way from one point to another, as Foundry turns a token to face it. */
export const facing = (/** @type {Point} */ from, /** @type {Point} */ to) => (Math.round(Math.atan2(from.x - to.x, to.y - from.y) / RADIANS) + CIRCLE) % CIRCLE;

/* ------------------------- an order ------------------------- */

/**
 * What one order costs, and why.
 * @param {Figures} figures
 * @param {{irregular: boolean, far: boolean, disordered: boolean, casting: boolean, lieutenant: boolean}} at
 * @returns {{cost: number | null, base: number | null, why: {key: string, value: number}[]}} `cost` null where the article's is not read
 */
export function orderCost(figures, at) {
  const [base, extra, less, least] = ["orderCost", "extraCost", "lieutenantLess", "leastCost"].map((key) => read(figures, key));
  const why = [
    ...(/** @type {const} */ (["irregular", "far", "disordered", "casting"])).filter((key) => at[key]).map((key) => ({ key, value: extra ?? 0 })),
    ...(at.lieutenant ? [{ key: "lieutenant", value: 0 - (less ?? 0) }] : []),
  ];
  if (base === null || base === undefined) return { cost: null, base: null, why };
  return { cost: Math.max(least ?? 0, why.reduce((sum, { value }) => sum + value, base)), base, why };
}

/**
 * What a platoon may not be told as it stands, each with why: one that is engaged neither marches nor charges (RR 292), a charge ends in its attack and a retreat in nothing (RR 293), and spells ask for a platoon that stood still and in order (SKS 9).
 * @param {{engaged: boolean, disordered: boolean, move: string}} at
 * @returns {{moves: Record<string, string>, acts: Record<string, string>}}
 */
export function openTo({ engaged, disordered, move }) {
  const moves = engaged ? { march: "engaged", charge: "engaged" } : {};
  if (move === "retreat" || move === "charge") return { moves, acts: Object.fromEntries(ACTS.filter((act) => move === "retreat" || act !== "attack").map((act) => [act, move])) };
  if (move !== "hold") return { moves, acts: { cast: "still" } };
  return { moves, acts: disordered ? { cast: "disordered" } : {} };
}

/**
 * How far a commander's voice carries, in feet.
 * @param {Figures} figures
 * @param {number | null} points
 */
export function reachOf(figures, points) {
  const per = read(figures, "reachPer");
  return points === null || per === null ? null : points * per;
}

/**
 * How many units a creature with no Charisma can control: by its Hit Dice (RR 435), null where the page was not read.
 * @param {Figures} figures the officers', of the battle's tables
 * @param {number} hd
 */
export function monsterLeadership(figures, hd) {
  const [base, per] = [read(figures, "leadershipBase"), read(figures, "leadershipPer")];
  return base === null || !per ? null : base + Math.floor(hd / per);
}

/** The strategic ability of a creature with no scores (RR 436), before what the Judge makes of its wits. */
export function monsterStrategy(/** @type {Figures} */ figures, /** @type {number} */ hd) {
  const per = read(figures, "strategicPer");
  return per ? Math.floor(hd / per) : null;
}

/** An officer's figures held to the most and the least the page allows (RR 435-436). */
export const officerHeld = (/** @type {Figures} */ figures) => ({
  leadership: (/** @type {number | null} */ value) => (value === null ? null : Math.min(value, read(figures, "leadershipMost") ?? value)),
  strategic: (/** @type {number | null} */ value) => (value === null ? null : Math.max(0 - (read(figures, "strategicLeast") ?? Infinity), Math.min(value, read(figures, "strategicMost") ?? value))),
});

/** The leadership bonus to initiative of one who fights free of any platoon. */
export function heroicBonus(/** @type {Figures} */ figures, /** @type {number} */ level) {
  const [bonus, per] = [read(figures, "heroicBonus"), read(figures, "heroicPer")];
  return bonus === null || !per ? 0 : bonus * Math.floor(level / per);
}

/* ------------------------- an attack ------------------------- */

/**
 * Who throws after the front rank: the rank behind changes places with it, or reaches over it.
 * @param {string} formation
 * @param {{long: boolean, missile: boolean}} how
 * @returns {"rotate" | "reach" | ""}
 */
export function secondRank(formation, { long, missile }) {
  if (missile) return "rotate";
  if (long && REACHES.has(formation)) return "reach";
  if (long && formation === "irregularFoot") return "";
  return ROTATES.has(formation) ? "rotate" : "";
}

/**
 * How many are down before a platoon is shaken: those one attack fells, and those lost in all (the part of a platoon rounds up).
 * @param {Tables} tables
 * @param {{size: string, start: number}} foe
 */
export function breaksAt({ sizes, figures }, { size, start }) {
  const share = read(figures, "moraleShare");
  return { disorder: sizes.find(({ id }) => id === size)?.felled ?? null, morale: share === null ? null : Math.ceil(start * share), leastFelled: read(figures, "moraleFelled") ?? 1 };
}

/** @typedef {{id: string, hp: number, ac: number}} Mark one of those an attack may strike */
/** @typedef {{natural: number, total: number, damage: number}} Thrown */
/** @typedef {{natural: number, total: number, damage: number, target: string, hit: boolean, felled: boolean, cleave: boolean, hand: number}} Blow `hand` which of the rank threw it */

/**
 * One rank's attack, with the cleaves of those who fell somebody. The marks are struck in place. Those behind come within reach only
 * as those before them fall: to a cleave, by the ground it gains, and to the next rank (SKS 8, steps 1 and 2).
 * @param {object} rank
 * @param {number} rank.count how many throw
 * @param {number} rank.cleaves how many more each may throw, one for each it fells
 * @param {Mark[]} rank.marks the nearest first
 * @param {number} [rank.open] how many of the marks can be struck at once, all of them where nobody says
 * @param {boolean} rank.random whether chance picks the mark, as it does a missile's
 * @param {(count: number) => Promise<Thrown[]>} rank.throwAll
 * @param {(thrown: Thrown, mark: Mark) => boolean} rank.hits
 * @param {(mark: Mark, damage: number) => number} rank.hurt what the damage comes to on that mark
 * @param {() => number} rank.chance
 */
export async function strike({ count, cleaves, marks, open = marks.length, random, throwAll, hits, hurt, chance }) {
  /** @type {Blow[]} */
  const blows = [];
  let hands = Array.from({ length: count }, (_, at) => ({ at, left: cleaves, cleave: false }));
  while (hands.length > 0 && marks.some(({ hp }) => hp > 0)) {
    const thrown = await throwAll(hands.length);
    /** @type {typeof hands} */
    const again = [];
    const before = marks.filter(({ hp }) => hp > 0).slice(0, open);
    for (const [i, hand] of hands.entries()) {
      const up = before.filter(({ hp }) => hp > 0);
      const met = before[hand.at % Math.max(1, Math.min(count, before.length))];
      const nearest = met && met.hp > 0 ? met : up[0];
      const mark = random ? up[Math.floor(chance() * up.length)] : nearest;
      const one = thrown[i];
      if (!mark || !one) break;
      const hit = hits(one, mark);
      if (hit) mark.hp -= hurt(mark, one.damage);
      const felled = hit && mark.hp <= 0;
      blows.push({ ...one, target: mark.id, hit, felled, cleave: hand.cleave, hand: hand.at });
      if (felled && hand.left > 0) again.push({ ...hand, left: hand.left - 1, cleave: true });
    }
    hands = again;
  }
  return talliedOf(blows);
}

/** What a rank's blows come to; `fellers` counts who felled somebody, each once however many it was. */
export function talliedOf(/** @type {Blow[]} */ blows) {
  const fatal = blows.filter(({ felled }) => felled);
  return { blows, throws: blows.length, hits: blows.filter(({ hit }) => hit).length, felled: fatal.length, fellers: new Set(fatal.map(({ hand }) => hand)).size };
}

/**
 * What an attack did to the platoon it fell on.
 * @param {{felled: number, down: number, at: ReturnType<typeof breaksAt>}} done `down` is how many it has lost in all
 */
export const shaken = ({ felled, down, at }) => ({ disordered: at.disorder !== null && felled >= at.disorder, morale: at.morale !== null && felled >= at.leastFelled && down >= at.morale });

/** Whether enough of those who struck pressed on for the platoon to follow them. */
export function presses(/** @type {Figures} */ figures, /** @type {number} */ advanced, /** @type {number} */ struck) {
  const share = read(figures, "dressShare");
  return share !== null && struck > 0 && advanced > struck * share;
}

/** The gap in feet between two upright boxes in pixels, 0 where they touch. */
export function gapOf(/** @type {{x: number, y: number, w: number, h: number}} */ a, /** @type {{x: number, y: number, w: number, h: number}} */ b, /** @type {number} */ pixels) {
  const dx = Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w));
  const dy = Math.max(0, a.y - (b.y + b.h), b.y - (a.y + a.h));
  return Math.max(dx, dy) / pixels;
}

/** The most platoons one row makes; the last holds the rest, so a number typed too long is no wait. */
export const MOST_PLATOONS = 200;

/**
 * Share a count of bodies out among the platoons they stand in: each is filled before the next, and more are made for the rest.
 * @template {Body & {id: string}} Unit
 * @param {Unit[]} bands those of one row, in order
 * @param {number} count
 * @param {{sizes: Size[], made: (like: Unit) => Unit}} how `made` answers a fresh platoon like the first
 * @returns {Unit[]}
 */
export function apportion(bands, count, { sizes, made }) {
  const [first] = bands;
  if (!first) return [];
  const full = count > 1 ? sizes.find(({ id }) => id === first.size)?.most ?? Math.max(count, first.whole ?? 0) : 1;
  /** @type {Unit[]} */
  const out = [];
  let left = count;
  for (let at = 0; at === 0 || left > 0; at += 1) {
    const like = bands[at] ?? made(first);
    const whole = Math.max(1, (like.whole ?? 0) > 1 ? like.whole ?? full : full);
    const men = at === MOST_PLATOONS - 1 ? left : Math.min(left, whole);
    out.push({ ...like, men, whole });
    left -= men;
  }
  return out;
}
