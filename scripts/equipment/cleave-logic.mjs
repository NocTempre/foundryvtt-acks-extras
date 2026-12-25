// @ts-check
/**
 * The arithmetic of a cleave (RR 302) and of a charge carried through it (RR
 * 293, 295), over plain data. Foundry-free.
 */

/** The key under the module's flags of what an attack card holds for the cleave it may lead to. */
export const CLEAVE_FLAG = "cleave";

/** @typedef {"none" | "charge" | "countercharge" | "set"} ChargeKind */

/** Every way an attack may stand to a charge, in the order the attack window lists them. */
export const CHARGE_KINDS = /** @type {readonly ChargeKind[]} */ (Object.freeze(["none", "charge", "countercharge", "set"]));

/**
 * @param {unknown} value
 * @returns {ChargeKind}
 */
export const chargeKindOf = (value) => CHARGE_KINDS.find((kind) => kind === value) ?? "none";

/**
 * A stored or typed count as a whole number of 0 or more, or null.
 * @param {unknown} value
 * @returns {number | null}
 */
export function wholeCount(value) {
  if (typeof value !== "number" && (typeof value !== "string" || value.trim() === "")) return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : null;
}

/**
 * Whether an attack card's stored Apply result took its target from above 0 hit points to 0 or fewer.
 * @param {{state?: string, before?: number | null, after?: number | null} | null | undefined} result
 * @returns {boolean}
 */
export const felledBy = (result) =>
  result?.state === "applied" && typeof result.before === "number" && typeof result.after === "number" && result.before > 0 && result.after <= 0;

/**
 * The cleaves a round allows: the creature's own and a magic weapon's, held to
 * the weapon's limit where it has one. A unit takes some away and leaves the
 * fewest it grants anybody. Null where the creature's own is not known.
 * @param {{own: number | null, magic?: number, limit?: number | null, unit?: {fewer: number, least: number} | null}} parts
 * @returns {number | null}
 */
export function allowedCleaves({ own, magic = 0, limit = null, unit = null }) {
  if (own === null) return null;
  const sum = own + Math.max(0, magic);
  const held = limit === null ? sum : Math.min(sum, limit);
  return unit ? Math.max(unit.least, held - unit.fewer) : held;
}

/** @typedef {{round: number, used: number, allowed?: number | null}} SavedCount the count a combatant holds for one round */

/**
 * The count as it stands: the combatant's own while its round lasts, else the card's.
 * @param {{round: number | null, saved?: SavedCount | null, card?: {used?: number, allowed?: number | null}, worked: number | null}} p  `round` is null outside a fight
 * @returns {{used: number, allowed: number | null, left: number | null}}
 */
export function countNow({ round, saved = null, card = {}, worked }) {
  /** @type {{used?: number, allowed?: number | null}} */
  let held = {};
  if (round === null) held = card;
  else if (saved?.round === round) held = saved;
  const used = wholeCount(held.used) ?? 0;
  const allowed = wholeCount(held.allowed) ?? worked;
  return { used, allowed, left: allowed === null ? null : Math.max(0, allowed - used) };
}

/**
 * What a cleave keeps of the charge behind it: a charge or countercharge while
 * the attacker steps, a weapon set against a charge while the next target charged too.
 * @param {ChargeKind} kind
 * @param {{stepped: boolean, targetCharged: boolean}} facts
 * @returns {ChargeKind}
 */
export function chargeAfterCleave(kind, { stepped, targetCharged }) {
  if (kind === "set") return targetCharged ? "set" : "none";
  return stepped ? kind : "none";
}

/**
 * The dice an impact adds to a damage formula: one more of its first die, or
 * all of its dice again for a natural weapon. Blank where the formula has none.
 * @param {string} formula
 * @param {boolean} [natural]
 * @returns {string}
 */
export function impactDice(formula, natural = false) {
  const dice = formula.match(/\d*d\d+/giu) ?? [];
  return (natural ? dice : dice.slice(0, 1).map((die) => die.replace(/^\d*/u, "1"))).join(" + ");
}

/**
 * Whether a path of points keeps to one line, each within `slack` of the line from the first to the last.
 * @param {{x: number, y: number}[]} points
 * @param {number} slack
 * @returns {boolean}
 */
export function isStraight(points, slack) {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last) return false;
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  const length = Math.hypot(dx, dy);
  if (!length) return false;
  return points.every((p) => {
    const along = (p.x - first.x) * dx + (p.y - first.y) * dy;
    return along >= 0 && along <= length * length && Math.abs((p.x - first.x) * dy - (p.y - first.y) * dx) / length <= slack;
  });
}
