/**
 * What stands in the way of a cast, before it spends anything. Each finding is
 * a verdict id with a severity: a Player is blocked and a Judge only warned
 * (the repo's automation rule), except `concentrating`, which is always a
 * warning because ending the caster's concentration is the cast's effect and
 * never a refusal. FOUNDRY-FREE.
 */
import { conditionSet, forbiddenBy } from "../lib/conditions.mjs";
import { CAPACITY } from "./cast-capacity.mjs";
import { rowNeedsThrow } from "./cast-rows.mjs";
import { needsBearer } from "./cast-mods.mjs";
import { MOMENT } from "./cast-moment.mjs";
import { invocationFindings } from "./cast-level.mjs";

/** The verdict ids. */
export const VERDICT = Object.freeze({
  noSlot: "noSlot",
  offList: "offList",
  bookOnly: "bookOnly",
  severalTargets: "severalTargets",
  forbidden: "forbidden",
  oneBearer: "oneBearer",
  concentrating: "concentrating",
  declarationLost: "declarationLost",
  noDeclaration: "noDeclaration",
  declared: "declared",
  outOfRange: "outOfRange",
  tooManyTargets: "tooManyTargets",
  overPool: "overPool",
  tooManyInstances: "tooManyInstances",
  overCap: "overCap",
  invocationUnset: "invocationUnset",
  longCast: "longCast",
  summonCount: "summonCount",
  summonRefused: "summonRefused",
  gear: "gear",
  form: "form",
});

/**
 * The verdicts for one cast.
 *
 * `moment` and `declaration` (`cast-moment.mjs`) say where the cast stands in a
 * fight. A declaration being resolved (`declaration.valid`) spends nothing, so
 * it is never short of a slot; a lost declaration, or none where the turn needs
 * one, blocks a Player and warns a Judge, whose cast then runs fresh with a
 * spend; a second declaration is blocked and warned the same way. A spell
 * declared by hand on the combatant (`declaration.hand`) counts as a
 * declaration for the missing-declaration verdict.
 *
 * @param {object} from
 * @param {{verdict: string}} from.capacity  `castCapacity`'s answer
 * @param {boolean} [from.offList]  the spell is on no list the class casts from (`isOffList`); it is its own verdict, and no slot is judged where it stands
 * @param {boolean} [from.bookOnly]  the spell is kept in the spell book, outside the repertoire of the list it is cast through (`spellCapacity`'s `bookOnly`); its own verdict, listed before a slot's
 * @param {object[]} from.targets  the seat's targeted tokens
 * @param {Array<{row: object}>} from.rows  the rows the cast keeps
 * @param {Iterable<string>} [from.statuses]  the caster's status ids
 * @param {string} [from.act]  the act a condition can take away: a cast, or `attack` for an item used in lieu of attacking (TT 55)
 * @param {boolean} from.isGM
 * @param {number} [from.bearers]  how many tokens could bear a weapon buff; the targets by default
 * @param {boolean} [from.held]  the caster holds a concentration this cast would end
 * @param {string} [from.moment]  a `MOMENT` value; `free` by default
 * @param {{valid: object|null, lost: object|null, other: object|null, hand: boolean}|null} [from.declaration]  `declarationOf`'s answer
 * @param {{limit: number|null, parts: object[], out: object[]}|null} [from.range]  `rangeVerdicts`' answer; any target out of range is one verdict, carrying the targets, the limit and the range's parts
 * @param {number|null} [from.count]  the target count the import read, a cap; null where it was left blank
 * @param {{max: number|null, total: number}|null} [from.pool]  the Hit Dice the spell affects in all (`poolOf`, cast-range.mjs) and what the targets hold
 * @param {{counts: Record<string, number|null>, assigned?: Record<string, number>}|null} [from.instances]  by row key, each thrown row's instance count (`cast-instances.mjs`) and how many throws the seat's split assigns; a thrown row with no count here counts as one
 * @param {{value: number|null, cap: number|null, reads?: boolean}|null} [from.invocation]  `invocationLevel`'s answer with `reads`: a level above the tradition's cap and a level a row or figure reads and nothing sets are each a verdict (`invocationFindings`)
 * @param {Array<{key: string, notice: string, warn?: string, tip?: string}>} [from.procedure]  the findings the tradition's procedure adds (`cast-procedure.mjs`); each takes this plan's severity and carries its own text (`warn` is the Judge's wording, `tip` the page)
 * @param {{count: number|null, ceiling: number|null, refused?: {reason: string, notice: string}|null}|null} [from.summon]  a summoning's answer: the count asked and its ceiling at the caster level (`summonCeilingFor`), where a count above a stated ceiling is `summonCount`; `refused` is a refusal lib's request check gave before any click, which lib gives again at the placement to every seat, so it blocks a Judge too and carries lib's own words
 * @param {{notice: string, tip: string}|null} [from.gear]  what the caster has on that their class can't use (`castGear`); a warning for every seat, in its own words
 * @param {{notice: string, tip: string}|null} [from.form]  a form of the spell its caster doesn't know (`formsKnown`); a warning for every seat, in its own words
 * @returns {Array<{key: string, severity: "block"|"warn", conditions?: string[], out?: object[], limit?: number, parts?: object[], max?: number, over?: number, notice?: string, warn?: string, tip?: string}>}
 */
export function castVerdicts({ capacity, offList = false, bookOnly = false, targets = [], rows = [], statuses = [], isGM = false, bearers = targets.length, held = false, moment = MOMENT.free, declaration = null, range = null, pool = null, count = null, instances = null, invocation = null, procedure = [], summon = null, act = "cast", gear = null, form = null } = {}) {
  const severity = isGM ? "warn" : "block";
  const out = [];
  const resolving = moment === MOMENT.resolve && Boolean(declaration?.valid);
  if (moment === MOMENT.resolve && !resolving) {
    if (declaration?.lost) out.push({ key: VERDICT.declarationLost, severity });
    else if (!declaration?.hand) out.push({ key: VERDICT.noDeclaration, severity });
  }
  if (moment === MOMENT.declare && (declaration?.valid || declaration?.other)) out.push({ key: VERDICT.declared, severity });
  if (!resolving && offList === true) out.push({ key: VERDICT.offList, severity });
  else if (!resolving) {
    if (bookOnly === true) out.push({ key: VERDICT.bookOnly, severity });
    if (capacity?.verdict === CAPACITY.none) out.push({ key: VERDICT.noSlot, severity });
  }
  // One throw is aimed at one target; a count above one is split among targets, so only a count of one or a blank one is left with several.
  const thrown = rows.filter(({ row }) => rowNeedsThrow(row));
  if (targets.length > 1 && thrown.some(({ key }) => !(Number(instances?.counts?.[key]) > 1))) out.push({ key: VERDICT.severalTargets, severity });
  // A split that assigns more throws than the count is a verdict of its own: the first row over names its figures.
  const over = thrown.find(({ key }) => Number(instances?.assigned?.[key]) > Number(instances?.counts?.[key]));
  if (over) out.push({ key: VERDICT.tooManyInstances, severity, max: instances.counts[over.key], over: instances.assigned[over.key] - instances.counts[over.key] });
  // A declared spell takes its targets when it resolves, so neither check belongs to the declaring.
  if (moment !== MOMENT.declare) {
    if (range?.out?.length) out.push({ key: VERDICT.outOfRange, severity, out: range.out, limit: range.limit, parts: range.parts });
    const cap = Number(count);
    if (count != null && count !== "" && Number.isFinite(cap) && cap > 0 && targets.length > cap) out.push({ key: VERDICT.tooManyTargets, severity, max: cap, over: targets.length - cap });
    if (pool?.max != null && pool.total > pool.max) out.push({ key: VERDICT.overPool, severity, max: pool.max, over: pool.total - pool.max });
  }
  for (const finding of invocationFindings(invocation)) out.push({ ...finding, severity });
  // A time longer than a round is cast outside the initiative order: a Player is stopped and a Judge's cast resolves at its confirm.
  if (moment === MOMENT.long) out.push({ key: VERDICT.longCast, severity });
  for (const found of procedure ?? []) out.push({ key: found.key, severity, notice: found.notice ?? "", ...(found.warn ? { warn: found.warn } : {}), ...(found.tip ? { tip: found.tip } : {}) });
  const asked = Number(summon?.count);
  const ceiling = Number(summon?.ceiling);
  if (summon?.count != null && summon?.ceiling != null && Number.isFinite(asked) && Number.isFinite(ceiling) && ceiling >= 0 && asked > ceiling) out.push({ key: VERDICT.summonCount, severity, max: ceiling, over: asked - ceiling });
  if (summon?.refused) out.push({ key: VERDICT.summonRefused, severity: "block", reason: summon.refused.reason, notice: summon.refused.notice });
  if (needsBearer(rows) && bearers !== 1) out.push({ key: VERDICT.oneBearer, severity });
  const stopped = forbiddenBy(conditionSet(statuses), act);
  if (stopped.length) out.push({ key: VERDICT.forbidden, severity, conditions: stopped });
  if (held) out.push({ key: VERDICT.concentrating, severity: "warn" });
  if (gear) out.push({ key: VERDICT.gear, severity: "warn", ...gear });
  if (form) out.push({ key: VERDICT.form, severity: "warn", ...form });
  return out;
}

/** Does any verdict stop this seat's cast? */
export const blocked = (verdicts) => (verdicts ?? []).some((v) => v.severity === "block");

/**
 * The verdict a list raises against a cast before anything else is asked, or
 * null: the spell is on none of the lists the class casts from, it is kept in
 * the spell book outside the list's repertoire, or the list's own slots at the
 * spell's level are all used, the first of these that holds. A capacity read
 * from the system's slot count, where no list's slot row answers, raises no
 * slot verdict here: on a class that casts from lists that count is one grid
 * for every list. The Magic tab's row and the gate claimant (`cast-gate.mjs`)
 * both judge with this.
 * @param {object} from
 * @param {ReturnType<import("./cast-capacity.mjs").castCapacity>} [from.capacity]
 * @param {boolean} [from.offList]  `isOffList`
 * @param {boolean} [from.bookOnly]  `spellCapacity`'s `bookOnly`
 * @param {boolean} [from.isGM]  a GM is warned where another seat is blocked
 * @returns {{key: string, severity: "block"|"warn"}|null}
 */
export function listGate({ capacity, offList = false, bookOnly = false, isGM = false } = {}) {
  const found = castVerdicts({ capacity, offList, bookOnly, isGM }).find((v) => v.key === VERDICT.offList || v.key === VERDICT.bookOnly || v.key === VERDICT.noSlot);
  if (!found) return null;
  if (found.key === VERDICT.noSlot && !["tradition", "pool"].includes(capacity?.source)) return null;
  return found;
}
