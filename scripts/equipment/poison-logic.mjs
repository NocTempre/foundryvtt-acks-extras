// @ts-check
/**
 * A poison as an item carries it, and what it comes to once it is used. Pure:
 * no document is read or written here.
 *
 * `flags["acks-extras"].poison` is a dose's own, a coated weapon's or
 * ammunition's (with `appliedAt`, the world time it was put on), or a natural
 * attack's venom (without). `flags["acks-extras"].strike` is the same shape for
 * what a creature's attack or ability forces besides: a grab, a gaze, a breath,
 * a dread. Each figure is the importer's or a hand's; a blank one stays blank.
 */
import { CONDITION_IDS } from "../lib/conditions.mjs";
import { numOrNull } from "../lib/util.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";

/** @typedef {{time: string, unit: string}} Span A length: a count or dice, and its unit; `instant` has no count. */
/** @typedef {{kind: string, amount: string, unit: string, after: Span|null}} PoisonEffect `kind` is `damage` or a condition; `amount` its dice or its length; `after` its own onset where it keeps one apart from the poison's. */
/** @typedef {{saveMod: number|null, injury: Span|null, ingestion: Span|null, effects: PoisonEffect[], forage: number|null, source: string, cite: string, appliedAt: number|null, save: string, type: string, pass: string, sized: boolean, from: number|null, when: string, within: number|null, rest: Span|null, deepens: boolean, spares: number|null, smaller: boolean, blunt: boolean, flings: boolean, follows: string, venom: boolean}} Poison `save` is the throw it calls for, `type` what its damage is, `pass` what a passed save leaves of the damage (`PASSES`), `sized` that the save counts the two sizes, `from` the lowest natural roll that brings it on, `when` what brings a strike on besides a hit or a use, `within` the feet it reaches, `rest` how long a passed save holds, `deepens` that it frightens a creature already afraid, `spares` the share of its bearer's Hit Dice from which a creature is safe, `smaller` that only a creature smaller than its bearer is asked, `blunt` that no blow known to be other than bludgeoning brings it on, `flings` that a failed save throws the creature back as far as the blow dealt, `follows` the attack whose hits set it off, `venom` that it is a venom though no blow brings it on. */
/** @typedef {{secondSave?: unknown, secondShare?: unknown, thirdSave?: unknown}} AgingFigures The imported row a coat weakens by (JJ p. 93). */

/** The ways a poison gets in. */
export const ROUTES = Object.freeze(["injury", "ingestion"]);

/** The units a length is counted in. */
export const LASTING_UNITS = Object.freeze(["round", "turn", "hour", "day"]);
export const ONSET_UNITS = Object.freeze(["instant", ...LASTING_UNITS]);

/** What a poison may do: damage, or a condition of the module's catalogue. */
export const EFFECT_KINDS = Object.freeze(["damage", "paralyzed", "incapacitated", "mad", "queasy", "dead"]);

/** What a strike may do: damage, hit points back, death, or any condition of the catalogue. */
export const STRIKE_KINDS = Object.freeze(["damage", "regain", "dead", ...CONDITION_IDS]);

/** The turn starts that bring a strike on by itself: its bearer's own, that of a creature within its reach, its bearer's for each creature it holds, or that of a creature it has swallowed. */
export const STRIKE_TURNS = Object.freeze(["own", "near", "held", "swallowed"]);

/** The share of the damage a passed save leaves, by the word a strike stores. */
export const PASSES = Object.freeze({ half: 0.5, full: 1 });

/**
 * The share of its damage a passed save leaves.
 * @param {Poison} poison
 * @returns {number}
 */
export const passShare = ({ pass }) => (pass === "half" || pass === "full" ? PASSES[pass] : 0);

/** The word a strike stores where it allows no save. */
export const NO_SAVE = "none";

/** The save and the damage of a poison, where it states none. */
const VENOM = Object.freeze({ save: "death", type: "poisonous" });

/** @param {unknown} value */
const text = (value) => (typeof value === "string" || typeof value === "number" ? String(value).trim() : "");

/**
 * A tick as a flag stores it or as a form sends it.
 * @param {unknown} raw
 */
const isTicked = (raw) => raw === true || raw === "true" || raw === "1";

/**
 * @param {unknown} raw
 * @returns {Span|null}
 */
function readSpan(raw) {
  if (!isRecord(raw)) return null;
  const unit = text(raw["unit"]);
  if (!ONSET_UNITS.includes(unit)) return null;
  return { time: unit === "instant" ? "" : text(raw["time"]), unit };
}

/**
 * A stored or typed poison made whole, or null where there is none. Effect rows
 * may arrive as a list or keyed by their place, as a form sends them.
 * @param {unknown} raw
 * @returns {Poison|null}
 */
export function readPoison(raw) {
  if (!isRecord(raw)) return null;
  const listed = raw["effects"];
  const keyed = isRecord(listed) ? Object.values(listed) : [];
  const rows = /** @type {unknown[]} */ (Array.isArray(listed) ? listed : keyed);
  return {
    saveMod: text(raw["saveMod"]) === "" ? null : numOrNull(raw["saveMod"]),
    injury: readSpan(raw["injury"]),
    ingestion: readSpan(raw["ingestion"]),
    effects: rows.filter((row) => isRecord(row)).filter((row) => STRIKE_KINDS.includes(text(row["kind"]))).map((row) => ({
      kind: text(row["kind"]), amount: text(row["amount"]), unit: LASTING_UNITS.includes(text(row["unit"])) ? text(row["unit"]) : "", after: readSpan(row["after"]),
    })),
    forage: text(raw["forage"]) === "" ? null : numOrNull(raw["forage"]),
    source: text(raw["source"]),
    cite: text(raw["cite"]),
    appliedAt: numOrNull(raw["appliedAt"]),
    save: text(raw["save"] ?? VENOM.save),
    type: text(raw["type"] ?? VENOM.type),
    pass: Object.hasOwn(PASSES, text(raw["pass"])) ? text(raw["pass"]) : "",
    sized: isTicked(raw["sized"]),
    from: text(raw["from"]) === "" ? null : numOrNull(raw["from"]),
    when: STRIKE_TURNS.includes(text(raw["when"])) ? text(raw["when"]) : "",
    within: text(raw["within"]) === "" ? null : numOrNull(raw["within"]),
    rest: readSpan(raw["rest"]),
    deepens: isTicked(raw["deepens"]),
    spares: text(raw["spares"]) === "" ? null : numOrNull(raw["spares"]),
    smaller: isTicked(raw["smaller"]),
    blunt: isTicked(raw["blunt"]),
    flings: isTicked(raw["flings"]),
    follows: text(raw["follows"]).toLowerCase(),
    venom: isTicked(raw["venom"]),
  };
}

/**
 * What an attack or an ability forces, or null where it forces nothing. A save
 * or a damage type it does not name is blank, and it takes hold at once where no
 * onset is given.
 * @param {unknown} raw
 * @returns {Poison|null}
 */
export function readStrike(raw) {
  return isRecord(raw) ? readPoison({ ...raw, save: raw["save"] ?? "", type: raw["type"] ?? "", injury: readSpan(raw["injury"]) ?? { unit: "instant" }, ingestion: null, forage: null, appliedAt: null }) : null;
}

/**
 * What a creature's special attack leaves as a dose, or null where it is no venom: one is marked a venom, or
 * is a blow whose damage is poisonous or whose save is a poison's.
 * @param {Poison|null} strike
 * @param {boolean} isBlow whether an attack carries it
 * @returns {Partial<Poison>|null}
 */
export function venomIn(strike, isBlow) {
  if (!strike) return null;
  const { saveMod, injury, effects, cite, pass, save, type } = strike;
  if (!strike.venom && !(isBlow && !strike.when && (type === VENOM.type || save === VENOM.save))) return null;
  return { saveMod, injury, effects, cite, pass, save: save || VENOM.save, type: type || VENOM.type };
}

/**
 * The effects a save leaves: all of them where it failed; where it passed, the
 * damage alone and only the share a pass leaves.
 * @param {Poison} poison
 * @param {boolean} saved
 * @returns {PoisonEffect[]}
 */
export const effectsLeft = (poison, saved) => (saved ? poison.effects.filter((effect) => passShare(poison) > 0 && effect.kind === "damage") : poison.effects);

/** The two fears a strike that deepens turns into the third. */
const AFRAID = Object.freeze(["cowering", "faltering"]);

/**
 * The effects as they fall on a creature with these conditions: where the poison
 * deepens fear, one already afraid is frightened instead (MM p. 18).
 * @param {{deepens: boolean}} poison
 * @param {PoisonEffect[]} effects
 * @param {{has: (id: string) => boolean}} statuses
 * @returns {PoisonEffect[]}
 */
export const effectsOn = ({ deepens }, effects, statuses) => (deepens && AFRAID.some((id) => statuses.has(id)) ? effects.map((effect) => (AFRAID.includes(effect.kind) ? { ...effect, kind: "frightened" } : effect)) : effects);

/**
 * Whether a creature is too strong for a strike: its level or Hit Dice reach the share of the bearer's that spares.
 * @param {{spares: number|null}} poison
 * @param {number|null} level
 * @param {number|null} hitDice the bearer's
 */
export const isSpared = ({ spares }, level, hitDice) => spares !== null && spares > 0 && Boolean(level) && Boolean(hitDice) && (level ?? 0) >= spares * (hitDice ?? 0);

/**
 * Whether a creature is too large for a strike that takes only a smaller one; a size not known never spares.
 * @param {{smaller: boolean}} poison
 * @param {number|null} size its place on the ladder of sizes
 * @param {number|null} own the bearer's
 */
export const isTooLarge = ({ smaller }, size, own) => smaller && size !== null && own !== null && size >= own;

/**
 * Whether a blow's damage is of a kind that brings a strike on.
 * @param {{blunt: boolean}} poison
 * @param {string[]} types what the blow dealt, none where it is not known
 */
export const isDealtRight = ({ blunt }, types) => !blunt || types.length === 0 || types.includes("bludgeoning");

/**
 * How many days ago a coat was put on, null for a poison that is no coat.
 * @param {{appliedAt: number|null}} poison
 * @param {number} now
 * @param {number} secondsPerDay
 */
export const daysApplied = ({ appliedAt }, now, secondsPerDay) => (appliedAt === null ? null : Math.max(0, Math.floor((now - appliedAt) / secondsPerDay)));

/**
 * What a coat's age does to it (JJ p. 93): `bonus` to the save, the `share` of
 * its damage left, and `blank` where the age matters and no figure is imported,
 * so the coat stands as printed and the card says so. Past the last printed day
 * the last day's figures stand.
 * @param {number|null} days
 * @param {AgingFigures|null} figures
 * @returns {{bonus: number, share: number, blank: boolean}}
 */
export function agedBy(days, figures) {
  if (days === null || days < 1) return { bonus: 0, share: 1, blank: false };
  const bonus = numOrNull(days === 1 ? figures?.secondSave : figures?.thirdSave);
  const share = days === 1 ? numOrNull(figures?.secondShare) : 0;
  return bonus === null || share === null ? { bonus: 0, share: 1, blank: true } : { bonus, share, blank: false };
}

/**
 * One use of a poison, as its card keeps it: the save's modifier, the onset of
 * the way it got in, and the effects still left in it.
 * @param {Poison} poison
 * @param {{route?: string, days?: number|null, figures?: AgingFigures|null}} [use]
 * @returns {{route: string, saveMod: number|null, onset: Span|null, effects: PoisonEffect[], share: number, printed: number|null, bonus: number, days: number|null, agedBlank: boolean}}
 */
export function poisonUse(poison, { route = defaultRoute(poison), days = null, figures = null } = {}) {
  const aged = agedBy(days, figures);
  return {
    route,
    saveMod: poison.saveMod === null && aged.bonus === 0 ? null : (poison.saveMod ?? 0) + aged.bonus,
    onset: route === "ingestion" ? poison.ingestion : poison.injury,
    effects: poison.effects.filter((effect) => effect.kind !== "damage" || aged.share > 0),
    share: aged.share, printed: poison.saveMod, bonus: aged.bonus, days, agedBlank: aged.blank,
  };
}

/**
 * The way a poison gets in unless a hand says otherwise: a wound where it has that way.
 * @param {Poison} poison
 */
export const defaultRoute = (poison) => (!poison.injury && poison.ingestion ? "ingestion" : "injury");

/**
 * What an attack with a poisoned weapon calls for: a save of the struck
 * creature on a hit, of the attacker on an unmodified 1 with a coat (JJ p. 93)
 * unless trained (RR p. 116), else nothing.
 * @param {{poison: Poison|null, isHit: boolean, natural: number|null, trained: boolean}} attack
 * @returns {"target"|"attacker"|null}
 */
export function poisonedBy({ poison, isHit, natural, trained }) {
  if (!poison?.injury || poison.effects.length === 0 || poison.when || poison.follows) return null;
  if (poison.from !== null && (natural ?? 0) < poison.from) return null;
  if (natural === 1 && poison.appliedAt !== null) return trained ? null : "attacker";
  return isHit ? "target" : null;
}
