/**
 * What the dungeon's rest prompt decides, as arithmetic: when a party is asked
 * to rest, which interval a prompt belongs to, what each member's row says and
 * whether it starts ticked (RR p. 271, the rest interval).
 *
 * Foundry-free. `rest-prompt.mjs` reads the world and hands the facts in.
 */
import { PLAN_REASONS } from "./turn-plan-logic.mjs";

/**
 * The interval a prompt belongs to: the turn the party last rested on. It stays
 * the same while turns pass without a rest and changes when a rest resets the
 * count, so a prompt is shown once for each interval.
 * @param {{turnsTotal?: number, turnsSinceRest?: number}} clock
 */
export const restPromptKey = (clock) => (clock?.turnsTotal ?? 0) - (clock?.turnsSinceRest ?? 0);

/**
 * Whether the party is in a place a prompt is asked: a dungeon delve, with the
 * interval reached (`due`, from `restDueFor`), no fight and no move this turn.
 * @param {{mode: string, inCombat: boolean, moved: boolean, due: boolean}} facts
 */
export const promptWanted = ({ mode, inCombat, moved, due }) => mode === "delve" && !inCombat && !moved && Boolean(due);

/** A row's states, in the order they are told. */
export const ROW_STATES = Object.freeze({
  down: "down",
  left: "left",
  detached: "detached",
  chosen: "chosen",
  busy: "busy",
  endures: "endures",
  owes: "owes",
});

/**
 * One member's row: its state, whether a seat may tick it and whether it starts
 * ticked. A member who cannot take part is listed disabled. A member who
 * already chose Rest is done. A member busy with another choice is left
 * unticked, since a lock replaces the choice whole. A member who owes no rest
 * is unticked and a member who owes it is ticked.
 * @param {object} member
 * @param {string|null} member.block The party's own refusal for this member (`memberBlock`), or null.
 * @param {boolean} member.endures The member owes no rest.
 * @param {object|null} member.entry The member's stored plan entry.
 * @param {string} member.restKey The activity key of Rest.
 * @returns {{state: string, disabled: boolean, ticked: boolean}}
 */
export function restRowState({ block, endures, entry, restKey }) {
  if (block === PLAN_REASONS.down) return { state: ROW_STATES.down, disabled: true, ticked: false };
  if (block === PLAN_REASONS.left) return { state: ROW_STATES.left, disabled: true, ticked: false };
  if (block === PLAN_REASONS.detached) return { state: ROW_STATES.detached, disabled: true, ticked: false };
  if (block) return { state: ROW_STATES.down, disabled: true, ticked: false };
  const open = entry && entry.resolvedTurn == null;
  if (open && entry.key === restKey) return { state: ROW_STATES.chosen, disabled: true, ticked: false };
  if (open) return { state: ROW_STATES.busy, disabled: false, ticked: false };
  if (endures) return { state: ROW_STATES.endures, disabled: false, ticked: false };
  return { state: ROW_STATES.owes, disabled: false, ticked: true };
}

/**
 * How a member's players stand: `present` when one who owns them is connected,
 * `away` when owners exist and none is connected, `none` when no player owns
 * them. A row the Judge answers for starts ticked only when nobody present
 * would answer it.
 * @param {{active: boolean}[]} owners The non-Judge users who own the member.
 * @returns {"present"|"away"|"none"}
 */
export function seatKind(owners) {
  if (!owners.length) return "none";
  return owners.some((u) => u.active) ? "present" : "away";
}

/** Whether a Judge's row starts ticked: it is tickable, owes rest by default, and no present player answers it. */
export const judgeStartsTicked = (row, seat) => row.ticked && !row.disabled && seat !== "present";
