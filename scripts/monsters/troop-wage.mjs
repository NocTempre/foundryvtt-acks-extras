/**
 * What one body of a generated beastman stack costs a month in a hired unit:
 * the troop row's regular wage (RR p. 441, Beastman Troops) and, for a special
 * troop, the elite addition (MM p. 55, from AXIOMS 4; repeated at RR p. 434).
 * Pure, and holds no figure of the page's: the regular wage is the `wage` of
 * the imported troop row (`kits.mjs` `importedKits().troops`), and the
 * addition's three figures (a step of regular wage, the gold each step adds,
 * and the least addition) are `importedOrganisation().organisation.figures`,
 * both passed in.
 *
 * A stack is read as a troop line where it was generated in a variant the
 * troop table prints, or with a special troop picked. Its row is the variant
 * and the troop type of the kit it wears (`extras.kit.troop` on its creature,
 * which the Kit axis and a kit given to the stack both write). An addition is
 * worked in proportion to the regular wage, so a wage between two steps takes
 * a part of one, rounded as the book rounds every figure (RR p. 10, a half to
 * the even whole), and is held at the least addition.
 */
import { MODULE_ID } from "./constants.mjs";
import { NO_TROOP } from "./organisation.mjs";
import { STANDARD_ROLE } from "../importer/leader-roles.mjs";
import { roundHalfEven } from "../lib/hp-logic.mjs";

const fold = (v) => String(v ?? "").trim().toLowerCase();
const finite = (v) => v !== null && v !== "" && v !== undefined && Number.isFinite(Number(v));

/**
 * The monthly wage of one body of a stack, as `{each, base, extra, reason}`, or
 * null where the stack is not a troop line (a hired mercenary stack, a creature
 * nothing generated, a variant the troop table does not print with no special
 * troop picked), which the caller reads its own way.
 *
 * `each` is `base` plus `extra` (`extra` is null for a regular troop) and is null
 * with a `reason` where a part is missing, so nothing is billed in its place:
 * `rank` (a leader is not paid the troop wage), `noKit` (the creature wears no
 * kit naming a troop type), `noBase` (the troop table holds no wage for the
 * variant and troop type) and `noElite` (a special troop whose three figures
 * are not all read).
 * @param {object} stack a group's stack
 * @param {{troops?: object[], figures?: object}} tables `importedKits().troops` and `importedOrganisation().organisation.figures`
 * @returns {{each: number|null, base: number|null, extra: number|null, reason: ""|"rank"|"noKit"|"noBase"|"noElite"}|null}
 */
export function troopWage(stack, { troops = [], figures = {} } = {}) {
  const snapshot = stack?.template?.snapshot;
  const choices = snapshot?.flags?.[MODULE_ID]?.generated?.choices ?? {};
  const variant = fold(choices.variant);
  const special = fold(choices.troop) || NO_TROOP;
  const elite = special !== NO_TROOP;
  if (!elite && !(variant && troops.some((r) => r.kind === variant))) return null;
  const missing = (reason) => ({ each: null, base: null, extra: null, reason });
  if ((fold(choices.role) || STANDARD_ROLE) !== STANDARD_ROLE) return missing("rank");
  const kitTroop = snapshot?.flags?.[MODULE_ID]?.extras?.kit?.troop;
  if (!kitTroop) return missing("noKit");
  const row = troops.find((r) => r.kind === variant && r.troop === kitTroop);
  if (!finite(row?.wage)) return missing("noBase");
  const base = Number(row.wage);
  if (!elite) return { each: base, base, extra: null, reason: "" };
  const { wageExtra, wageEvery, wageMin } = figures ?? {};
  if (!finite(wageExtra) || !finite(wageEvery) || !finite(wageMin) || !(Number(wageEvery) > 0)) return { each: null, base, extra: null, reason: "noElite" };
  // The product first: a whole gold figure over a whole step is exact in floating point, so a half is seen as one.
  const extra = Math.max(Number(wageMin), roundHalfEven((base * Number(wageExtra)) / Number(wageEvery)));
  return { each: base + extra, base, extra, reason: "" };
}
