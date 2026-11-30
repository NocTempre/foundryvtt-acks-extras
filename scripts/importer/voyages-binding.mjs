/**
 * Voyage-table assembly: the raw RR ch. 7 reads → the engine-shaped `voyages`
 * tables the sea speed, navigation, hazard and hull-damage derivations read
 * via `expectTables`. The raw tables keep the pages' shapes — the wind grid's
 * factor cells and band spreads, prose windows around each printed figure;
 * this step turns them into the wind rows `seaSpeeds` brackets on, the
 * navigation and hazard targets and bonuses, each hazard's dice and rates, and
 * the hull damage shares — judgments the extractions must not make and the reader
 * must not repeat. No value ships.
 */
import { MODULE_ID } from "./constants.mjs";
import * as services from "../lib/services.mjs";
import { getLayer, PRIORITY } from "../lib/tables.mjs";
import { HOURS_PER_DAY } from "../lib/time-unit.mjs";
import { assembledDoc } from "./produces.mjs";
import { parseMultiplier } from "./travel-binding.mjs";
import { parseTargetPlus, parseSignedClause } from "./binding-parse.mjs";

/** The engine doc both halves agree on (acks-extras `expectTables`). */
export const VOYAGES_DOC_ID = "voyages";

/**
 * The engine tables this binding assembles, each with the raw table(s) it is
 * read from: the producer list `tools/validate-producers.mjs` checks readers
 * against, and the map `assembledDoc` cites the assembled tables by.
 */
export const PRODUCES = Object.freeze({
  [VOYAGES_DOC_ID]: {
    windStrength: "windStrengthRaw",
    tacking: "voyagesProse",
    berth: "voyagesProse",
    crew: "voyagesProse",
    masterMariner: "voyagesProse",
    seatRanks: "voyagesProse",
    hunger: "voyagesProse",
    mast: "voyagesProse",
    day: "voyagesProse",
    hazardThrow: "voyagesProse",
    hazards: "voyagesProse",
    repair: "voyagesProse",
    rounding: "voyagesProse",
    damageShares: "voyagesProse",
    navigation: "navigationRaw",
  },
});

/* ------------------------------------------------------------------ */
/*  Parsers                                                            */
/* ------------------------------------------------------------------ */

/** "+1" | "-2" | "0" → the signed number; junk → null. */
export function parseSigned(cell) {
  const m = /([+-]?\d+)/.exec(String(cell ?? ""));
  return m ? Number(m[1]) : null;
}

/** The first NdM in a window, with a `+K` or `-K` printed straight after it kept; junk → null. */
export function parseDice(window) {
  const m = /(\d+\s*d\s*\d+(?:\s*[+-]\s*\d+)?)/i.exec(String(window ?? ""));
  return m ? m[1].replace(/\s+/g, "").toLowerCase() : null;
}

/** The share a clause that says its quantity is halved leaves: one half; junk or any other word → null. */
export function parseHalved(window) {
  return /\bhalved\b|\bhalf\b/i.test(String(window ?? "")) ? 0.5 : null;
}

/** The first fraction or number in a window, as `parseMultiplier` reads it. */
export function parseShare(window) {
  return parseMultiplier(String(window ?? ""));
}

const WORD_FRACTIONS = { half: 0.5, third: 1 / 3, quarter: 0.25 };

/**
 * The share a clause opens with, written as a fraction ("a/b") or as a word
 * (half, third, quarter), whichever stands first in the window; any other
 * opening, or a share that is none or all, → null. A later clause in the same
 * window is never read.
 */
export function parseOpeningShare(window) {
  const s = String(window ?? "").toLowerCase();
  const frac = /(\d+)\s*\/\s*(\d+)/.exec(s);
  const word = /\b(half|third|quarter)\b/.exec(s);
  const first = [frac && { at: frac.index, share: Number(frac[1]) / Number(frac[2]) }, word && { at: word.index, share: WORD_FRACTIONS[word[1]] }]
    .filter(Boolean)
    .sort((a, b) => a.at - b.at)[0];
  return first && Number.isFinite(first.share) && first.share > 0 && first.share < 1 ? first.share : null;
}

/** A whole number of at least one; anything else → null. */
const wholeRank = (n) => (Number.isInteger(Number(n)) && Number(n) >= 1 ? Number(n) : null);

/* ------------------------------------------------------------------ */
/*  Assembly                                                           */
/* ------------------------------------------------------------------ */

/**
 * The engine tables from the raw ones. Pure. Each half assembles independently,
 * so partial coverage still yields what its pages held.
 */
export function assembleVoyageTables(raw = {}) {
  const out = {};

  const wind = raw.windStrengthRaw;
  if (wind) {
    const rows = [];
    for (const [key, cells] of Object.entries(wind)) {
      // The spread rides the row from the label (spreadBand labelPattern).
      const sail = parseMultiplier(cells?.sail);
      const oar = parseMultiplier(cells?.oar);
      const row = {
        key,
        ...(Number.isFinite(cells?.min) ? { min: cells.min } : {}),
        max: Number.isFinite(cells?.max) ? cells.max : null,
        ...(sail != null ? { sail } : {}),
        ...(oar != null ? { oar } : {}),
      };
      const next = parseSigned(cells?.nextDay);
      if (next != null) row.nextDay = next;
      if (sail != null || oar != null) rows.push(row);
    }
    if (rows.length) {
      rows.sort((a, b) => (a.min ?? 0) - (b.min ?? 0));
      // A modified roll can pass the printed top: the last band opens upward.
      rows[rows.length - 1].max = null;
      out.windStrength = rows;
    }
  }

  const prose = raw.voyagesProse ?? {};
  const flat = Object.assign({}, ...Object.values(prose).filter((v) => v && typeof v === "object"), prose);

  const tackRate = parseShare(flat.tackRate);
  if (tackRate != null) out.tacking = { multiplier: tackRate };

  const berth = Number(flat.berthStone);
  if (Number.isFinite(berth) && berth > 0) out.berth = { stone: berth };

  // The page prices an unproficient hand as the crew it counts MISSING; a
  // share outside 0–1 is a misread, not a rate.
  const missing = parseShare(flat.unproficientMissing);
  if (missing != null && missing >= 0 && missing <= 1) out.crew = { unproficientMissing: missing };

  // The Seafaring rank the page names a master mariner by: a whole number of
  // ranks, at least one.
  const masterRank = Number(flat.masterRank);
  if (Number.isInteger(masterRank) && masterRank >= 1) out.masterMariner = { rank: masterRank };

  // The Seafaring ranks a captain's and a navigator's seat ask.
  const seatRanks = { captain: wholeRank(flat.captainRank), navigator: wholeRank(flat.navigatorRank) };
  for (const seat of Object.keys(seatRanks)) if (seatRanks[seat] == null) delete seatRanks[seat];
  if (Object.keys(seatRanks).length) out.seatRanks = seatRanks;

  // What a crew's hunger does to a vessel's speed: the share each rung leaves.
  const hunger = { underfed: parseOpeningShare(flat.underfed), starving: parseOpeningShare(flat.starving) };
  for (const rung of Object.keys(hunger)) if (hunger[rung] == null) delete hunger[rung];
  if (Object.keys(hunger).length) out.hunger = hunger;

  // The flat amount a stowed mast takes off the oars' speeds, and the hours
  // of a vessel's day; the day is whole hours short of a full day's.
  const stowedFeet = Number(flat.stowedFeet);
  if (Number.isFinite(stowedFeet) && stowedFeet > 0) out.mast = { stowedFeet };
  const dayHours = Number(flat.dayHours);
  if (Number.isInteger(dayHours) && dayHours >= 1 && dayHours < HOURS_PER_DAY) out.day = { hours: dayHours };

  if (raw.navigationRaw) {
    const targets = {};
    for (const [water, cells] of Object.entries(raw.navigationRaw)) {
      const t = parseTargetPlus(cells?.target);
      if (t != null) targets[water] = t;
    }
    const nav = { ...(Object.keys(targets).length ? { targets } : {}) };
    // One sentence prices both arts: the first bonus is one art's, the
    // second is both together.
    const bonuses = [...String(flat.oneArt ?? "").matchAll(/([+-]\s*\d+)/g)].map((m) => Math.abs(Number(m[1].replace(/\s+/g, ""))));
    if (bonuses[0] != null) nav.oneArt = bonuses[0];
    if (bonuses[1] != null) nav.bothArts = bonuses[1];
    if (Object.keys(nav).length) out.navigation = nav;
  }

  {
    // One sentence carries the captain's target and the master mariner's
    // parenthetical: the first N+ is the captain's, the second the master's.
    const throwTable = {};
    const targets = [...String(flat.captain ?? "").matchAll(/(\d+)\s*\+/g)].map((m) => Number(m[1]));
    if (targets[0] != null) throwTable.captain = targets[0];
    if (targets[1] != null) throwTable.masterMariner = targets[1];
    // A bonus clause (RR p. 27, JJ p. 68, MM p. 19).
    const half = parseSignedClause(flat.halfSpeed);
    const shallow = parseSignedClause(flat.shallowDraft);
    if (half != null) throwTable.halfSpeed = Math.abs(half);
    if (shallow != null) throwTable.shallowDraft = Math.abs(shallow);
    // The speed share that earns the bonus, and the share of a hazard's damage
    // taken at that speed; each is a fraction strictly between none and all.
    const speedShare = Number(flat.speedShare);
    if (Number.isFinite(speedShare) && speedShare > 0 && speedShare < 1) throwTable.speedShare = speedShare;
    const damageShare = parseHalved(flat.reducedDamage);
    if (damageShare != null) throwTable.damageShare = damageShare;
    if (Object.keys(throwTable).length) out.hazardThrow = throwTable;
  }

  {
    const hazards = {};
    const kelpDice = parseDice(flat.kelpFree);
    const kelpTons = /(\d+)\s*tons/i.exec(String(flat.kelpFree ?? ""));
    if (kelpDice) {
      hazards.kelpForest = {
        freeFormula: kelpDice,
        ...(kelpTons ? { hoursPerTons: 1, perTons: Number(kelpTons[1]) } : {}),
      };
    }
    const rock = parseDice(flat.rockDamage);
    if (rock) hazards.rockReefWreck = { damage: rock };
    const shoal = parseDice(flat.shoalDamage);
    if (shoal) {
      const refloat = parseDice(flat.refloat);
      const perStone = /(\d+)\s*st/i.exec(String(flat.lightenStone ?? ""));
      const pct = /(\d+)\s*%/.exec(String(flat.lighten ?? ""));
      const unload = /(\d+)\s*st/i.exec(String(flat.unloadStone ?? ""));
      hazards.sandbarShoal = {
        damage: shoal,
        ...(refloat ? { freeFormula: refloat } : {}),
        ...(pct && perStone ? { escapePctPerStone: Number(pct[1]) / 100, perStone: Number(perStone[1]) } : {}),
        ...(unload ? { unloadStonePerTurn: Number(unload[1]) } : {}),
      };
    }
    if (Object.keys(hazards).length) out.hazards = hazards;
  }

  {
    const WORD_INTS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
    const repair = {};
    const crewM = new RegExp(`(${Object.keys(WORD_INTS).join("|")}|\\d+)\\s*crew`).exec(String(flat.repairCrew ?? "").toLowerCase());
    if (crewM) repair.crewPerPoint = WORD_INTS[crewM[1]] ?? Number(crewM[1]);
    const fracM = /(half|third|quarter)/.exec(String(flat.seaHalf ?? "").toLowerCase());
    if (fracM) repair.seaFraction = WORD_FRACTIONS[fracM[1]];
    if (Object.keys(repair).length) out.repair = repair;

    const rounding = {};
    const vRound = /(\d+)/.exec(String(flat.roundVoyage ?? ""));
    const cRound = /(\d+)/.exec(String(flat.roundCombat ?? ""));
    if (vRound) rounding.voyageMiles = Number(vRound[1]);
    if (cRound) rounding.combatFeet = Number(cRound[1]);
    if (Object.keys(rounding).length) out.rounding = rounding;
  }

  {
    const shares = {};
    const light = parseShare(flat.lightBallista);
    const third = parseShare(flat.heavyThird);
    const spells = parseShare(flat.spells);
    const divisor = Number(flat.aoeDivisor);
    if (light != null) shares.lightBallista = light;
    if (third != null) shares.heavyThird = third;
    if (spells != null) shares.spells = spells;
    if (Number.isFinite(divisor)) shares.aoeDivisor = divisor;
    const sink = parseDice(flat.sinkDice);
    if (sink) shares.sinkDice = sink;
    if (Object.keys(shares).length) out.damageShares = shares;
  }

  return out;
}

/**
 * Merge the engine-shaped tables into the imported `voyages` doc, the raw
 * tables staying beside the assembled ones so a re-import grows the doc.
 */
export async function applyVoyagesImport() {
  const svc = services.get("ruledata-import");
  const doc = getLayer(VOYAGES_DOC_ID, PRIORITY.WORLD);
  if (!svc || !doc) return { assembled: [] };
  const engine = assembleVoyageTables(doc.tables ?? {});
  if (!Object.keys(engine).length) return { assembled: [] };
  await svc.importDoc(
    assembledDoc(doc, engine, PRODUCES[VOYAGES_DOC_ID]),
    { priority: PRIORITY.WORLD, source: MODULE_ID },
  );
  return { assembled: Object.keys(engine) };
}
