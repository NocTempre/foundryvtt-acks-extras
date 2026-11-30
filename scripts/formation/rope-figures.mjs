/**
 * The rope work's printed figures, read from the `formation` table the importer
 * assembles and nowhere else: the grappling hook's (RR p. 268:
 * `grappleRangePenalties`, `grappleCounterweightAc`, `grappleSlipBand`) and
 * rigging's (RR p. 269: `rappelSecureRounds`, `traverseSecureRounds`,
 * `traverseTightenRounds`, `traverseLoadPerRope`) and belaying's (RR p. 270:
 * `belayDangerBand`, `belayDangerMargin`). A Judge's override is free text,
 * so each reader accepts only the shape its consumer uses and answers null for the
 * rest. Nothing here knows a distance, a penalty, a count of rounds or a load; a
 * figure nobody imported answers null and the press that rests on it is refused as
 * an absence.
 */
import { formationValue } from "./constants.mjs";

/** A whole number from a stored figure, or null. */
const whole = (raw) => {
  const n = raw === null || raw === undefined || raw === "" ? NaN : Number(raw);
  return Number.isInteger(n) ? n : null;
};

/**
 * The distance bands a hook's throw is penalised by, nearest first, as
 * `[{min, max, penalty}]` in feet with `penalty` a magnitude above zero; null
 * where none is imported or any row is not an ascending, non-overlapping band.
 */
export function grappleBands() {
  const raw = formationValue("grappleRangePenalties");
  if (!Array.isArray(raw) || !raw.length) return null;
  const bands = raw.map((row) => ({ min: whole(row?.min), max: whole(row?.max), penalty: whole(row?.penalty) }));
  const sound = bands.every((b, i) => b.min !== null && b.max !== null && b.max >= b.min && b.penalty !== null && b.penalty > 0 && (i === 0 || b.min > bands[i - 1].max));
  return sound ? bands : null;
}

/** The top of the natural results that leave a failed hook seeming secure, a whole number from one, or null. */
export function grappleSlip() {
  const n = whole(formationValue("grappleSlipBand"));
  return n !== null && n >= 1 ? n : null;
}

/** The Armor Class range a Judge usually sets on a counterweight, `{min, max}`, or null; a hint for the field and never a default. */
export function grappleAcHint() {
  const raw = formationValue("grappleCounterweightAc");
  const [min, max] = [whole(raw?.min), whole(raw?.max)];
  return min !== null && max !== null && max >= min ? { min, max } : null;
}

/** A positive whole number of rounds from a stored figure, or null. */
const rounds = (key) => {
  const n = whole(formationValue(key));
  return n !== null && n >= 1 ? n : null;
};

/** The rounds one rope takes to secure for a rappel (RR p. 269), or null where none is imported. */
export const rappelSecureRounds = () => rounds("rappelSecureRounds");

/** The rounds the near end of a crawling traverse takes to secure, or null. */
export const traverseSecureRounds = () => rounds("traverseSecureRounds");

/** The rounds a crawling traverse takes to tighten, or null. */
export const traverseTightenRounds = () => rounds("traverseTightenRounds");

/** The stone one rope of a crawling traverse bears: a positive number, or null where none is imported. */
export function traverseLoadPerRope() {
  const raw = formationValue("traverseLoadPerRope");
  const n = raw === null || raw === undefined || raw === "" ? NaN : Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** The top of the natural results at which a belayer's throw fails whatever its total (RR p. 270), a whole number from one, or null where none is imported. */
export function belayBand() {
  const n = whole(formationValue("belayDangerBand"));
  return n !== null && n >= 1 ? n : null;
}

/** How far short of its target a belayer's failed throw puts him at risk of the fall himself (RR p. 270), a positive whole number, or null. */
export const belayMargin = () => rounds("belayDangerMargin");
