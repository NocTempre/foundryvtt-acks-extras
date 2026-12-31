// @ts-check
/**
 * The turn plan as the party's actor holds it: read, written, and cancelled for a move.
 * `turn-plan.mjs` resolves it.
 */
import { MODULE_ID } from "./constants.mjs";
import { makeLoc, unset } from "../lib/util.mjs";
import { cancelForMove } from "./turn-plan-logic.mjs";
import { getPartyActor, memberActorById } from "./formation-model.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** The party actor's flag holding the plan. */
export const PLAN_FLAG = "turnPlan";

/**
 * The stored plan, as a copy the caller may change; `{}` with no party actor or no plan.
 * @param {*} formation
 */
export function readPlan(formation) {
  const raw = getPartyActor(formation)?.getFlag?.(MODULE_ID, PLAN_FLAG);
  return raw && typeof raw === "object" ? foundry.utils.deepClone(raw) : {};
}

/**
 * Write the plan whole. A plain update merges, so an entry the new plan lacks
 * would survive it: the flag is replaced outright, and an empty plan removes it.
 * Nothing is written when the plan is unchanged.
 * @param {*} formation
 * @param {*} plan
 * @returns {Promise<boolean>} whether a write was made
 */
export async function writePlan(formation, plan) {
  const actor = getPartyActor(formation);
  if (!actor || !game.user.isGM) return false;
  const before = actor.getFlag(MODULE_ID, PLAN_FLAG) ?? {};
  if (JSON.stringify(before) === JSON.stringify(plan ?? {})) return false;
  const update = Object.keys(plan ?? {}).length
    ? { [`flags.${MODULE_ID}.${PLAN_FLAG}`]: foundry.data.operators.ForcedReplacement.create(plan) }
    : { [`flags.${MODULE_ID}.${PLAN_FLAG}`]: unset() };
  await actor.update(/** @type {*} */ (update));
  return true;
}

/**
 * The party moved: every open entry ends, and the table is told whose.
 * @param {*} formation
 */
export async function cancelPlanForMove(formation) {
  if (!game.user.isGM || !formation) return null;
  const { plan, cancelled } = cancelForMove(readPlan(formation));
  if (!cancelled.length) return { cancelled };
  await writePlan(formation, plan);
  const names = cancelled.map(({ actorId }) => memberActorById(formation, actorId)?.name ?? "?").join(", ");
  await ChatMessage.create({
    content: `<div class="acks-formation-card"><em>${foundry.utils.escapeHTML(loc("plan.moved", { names }))}</em></div>`,
    speaker: { alias: formation.name },
  });
  return { cancelled };
}
