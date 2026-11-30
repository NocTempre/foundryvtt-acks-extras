/**
 * The grappling hook's printed figures (RR p. 268), read from the `formation`
 * table the importer assembles (`grappleRangePenalties`, `grappleCounterweightAc`,
 * `grappleSlipBand`) and nowhere else: a Judge's override is free text, so each
 * reader accepts only the shape its consumer uses and answers null for the rest.
 * Nothing here knows a distance, a penalty or a natural result; a figure nobody
 * imported answers null and the throw that rests on it is refused as an absence.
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
