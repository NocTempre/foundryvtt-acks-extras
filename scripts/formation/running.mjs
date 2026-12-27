// @ts-check
/**
 * What running in a fight costs a character (RR p. 263): the Paralysis save
 * against being winded, once they have run for the imported count of rounds
 * changed by Constitution and each round after it, and the one for running over
 * difficult ground, which Foundry's own movement cost tells. A frightened or
 * faltering runner of any kind is offered one more (RR p. 308), with what the map shows
 * of their path: a doorway, a hard turn, or neither, for the table to judge by.
 *
 * The state is the token's running condition (`STATUS_RUNNING`), or a retreat
 * whose move went past the combat speed (RR p. 293); a move sets both
 * (`lib/run-mark.mjs`), read as the runner's turn ends. The rounds in a row
 * and the saves owed are a flag on the runner. Nothing rolls by itself: a card carries one button for each save. A
 * failed one sets the ordinary Winded or Prone condition, which the token's own
 * palette takes off; a party's rest takes Winded off its members.
 */
import { automationOn } from "../lib/automations.mjs";
import { MODULE_ID, formationValue } from "./constants.mjs";
import { formationSets, refuseCard, refuseQuiet } from "./rules.mjs";
import { acrobaticsTerm } from "./jumping.mjs";
import { bodiesOf } from "./party-record.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";
import { STATUS_RUNNING, TURN_ENDED_HOOK } from "../lib/constants.mjs";
import { PROFICIENCY_QUERIES, proficiencyTerm, proficiencyTermsReady } from "../lib/typed-modifiers.mjs";
import { conditionSet } from "../lib/conditions.mjs";
import { abilityMod } from "../lib/actor-read.mjs";
import { speedsOf } from "../lib/capacity.mjs";
import { feetPerUnit } from "../lib/distance-units.mjs";
import { asksBoard, askThrows, editedSave, saveRow } from "../lib/throw-dialog.mjs";
import { naturalDecidedLine } from "../lib/throws.mjs";
import { traceLine } from "../lib/roll-dialog.mjs";
import { postInChatMode } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { elementOf, isPrimaryGM, judgesAndOwners, makeLoc } from "../lib/util.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { segmentCrossing } from "../lib/wall-geometry.mjs";

/** @import { CardPress } from "../lib/card-buttons.mjs" */
/** @import { Saver, ThrowEdit } from "../lib/throw-dialog.mjs" */

/** @typedef {"winded" | "ground" | "fear"} Risk */

/** @typedef {TokenDocument.Implementation["movementHistory"]} Path  the waypoints a turn moved by */

/** @typedef {{combatId: string | null, round: number, count: number, due: Risk[]}} Run The rounds run in a row in one fight, and the saves owed for the last. */

const RUNNING_PREFIX = "ACKS-FORMATION.running";
const loc = makeLoc(RUNNING_PREFIX);

/** The rules set whose tables a run is read with. */
const party = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (formationSets["party"]);

/** The flag a runner's record is kept under. */
const RUN_FLAG = "running";

/** The `data-action` of a save's button. */
const SAVE_ACTION = "runningSave";

/** The save every risk is thrown on, and the condition each failure sets. */
const SAVE = "paralysis";
const COST = Object.freeze({ winded: "winded", ground: "prone", fear: "prone" });

/** The condition of a combatant that runs from the enemies engaging it. */
const RETREATING = "retreating";

/** The conditions that make a run a flight. */
const AFRAID = Object.freeze(["frightened", "faltering"]);

/** The cosine of a path's change of heading at or under which it is a hard turn: a right angle on a grid, and a little less for a hand's drawing. */
const HARD_TURN = 0.17;

/**
 * A runner's record once another turn ends running: a round after the last one
 * of the same fight adds to the count, the same round leaves it, any other starts it again.
 * @param {Partial<Run> | null | undefined} last
 * @param {{combatId: string | null, round: number}} turn
 * @returns {number}
 */
function roundsRun(last, { combatId, round }) {
  if (last?.combatId !== combatId || last.count === undefined) return 1;
  if (last.round === round) return last.count;
  return last.round === round - 1 ? last.count + 1 : 1;
}

/**
 * How many rounds a character may run before the first save, or null while the page's count is not imported.
 * @param {unknown} base
 * @param {number} conMod
 * @returns {number | null}
 */
const roundsAllowed = (base, conMod) => (typeof base === "number" && base > 0 ? Math.max(1, base + conMod) : null);

/**
 * Whether a combatant's turn was spent at running speed: marked Running, or in a retreat longer than the combat speed.
 * @param {Actor.Implementation} actor
 * @param {TokenDocument.Implementation | null | undefined} token
 * @param {Path} points
 * @returns {boolean}
 */
function ranThisTurn(actor, token, points) {
  if (actor.statuses.has(STATUS_RUNNING)) return true;
  if (!actor.statuses.has(RETREATING) || !token || points.length < 2) return false;
  const { combat } = speedsOf(actor);
  return combat !== null && token.measureMovementPath(points).distance * feetPerUnit(token.parent?.grid.units) > combat;
}

/**
 * Whether the turn's own path cost more than its length: Foundry's measure of difficult ground.
 * @param {TokenDocument.Implementation | null | undefined} token
 * @param {Path} points
 * @returns {boolean}
 */
function crossedRoughGround(token, points) {
  if (!token || points.length < 2) return false;
  const { cost, distance } = token.measureMovementPath(points);
  return cost > distance;
}

/**
 * What the map shows on a frightened runner's path: a doorway crossed, else a hard turn, else neither.
 * @param {TokenDocument.Implementation | null | undefined} token
 * @param {Path} points
 * @returns {"door" | "turn" | "unseen"}
 */
function seenOnPath(token, points) {
  const half = token?.parent ? { x: (token.width * token.parent.grid.sizeX) / 2, y: (token.height * token.parent.grid.sizeY) / 2 } : { x: 0, y: 0 };
  const path = points.map(({ x, y }) => ({ x: x + half.x, y: y + half.y })).filter((point, at, all) => point.x !== all[at - 1]?.x || point.y !== all[at - 1]?.y);
  const steps = path.slice(1).map((to, at) => ({ from: /** @type {{x: number, y: number}} */ (path[at]), to }));
  const doors = (token?.parent?.walls.contents ?? []).filter(({ door }) => (door ?? 0) > 0);
  if (steps.some(({ from, to }) => doors.some(({ c }) => segmentCrossing(from, to, /** @type {[number, number, number, number]} */ (c)) !== null))) return "door";
  const headings = steps.map(({ from, to }) => Math.atan2(to.y - from.y, to.x - from.x));
  const turned = headings.slice(1).some((heading, at) => Math.cos(heading - (headings[at] ?? heading)) <= HARD_TURN);
  return turned ? "turn" : "unseen";
}

/**
 * What a proficiency adds to a risk's save, as a part of the roll; null where the runner has none.
 * @param {Actor.Stored} actor
 * @param {Risk} risk
 * @returns {{key: string, label: string, value: number} | null}
 */
function proficiencyPart(actor, risk) {
  const term = risk === "winded" ? proficiencyTerm(actor, { ...PROFICIENCY_QUERIES.endurance, forWhat: SAVE }) : acrobaticsTerm(actor);
  if (!term || term.value === null || term.standAside) return null;
  return { key: risk, label: term.cite ? `${term.label} (${term.cite})` : term.label, value: term.value };
}

/**
 * The options both the board and the throw read a risk's save with.
 * @param {Actor.Stored} actor
 * @param {Risk} risk
 */
const saveOptions = (actor, risk) => ({ magical: false, parts: [proficiencyPart(actor, risk)] });

/**
 * A runner's turn ended: their count moves on and, where a save is owed, its card is posted.
 * @param {Combat.Implementation} combat
 * @param {Combatant.Implementation} combatant
 * @param {{round: number, path: Path}} turn
 * @returns {Promise<void>}
 */
async function endRun(combat, combatant, { round, path }) {
  const actor = /** @type {Actor.Stored | null} */ (combatant.actor);
  if (!actor) return;
  const last = /** @type {Partial<Run> | undefined} */ (actor.getFlag(MODULE_ID, RUN_FLAG));
  const count = roundsRun(last, { combatId: combat.id, round });
  const allowed = roundsAllowed(formationValue("runRounds"), abilityMod(actor, "con"));
  /** @type {Risk[]} */
  const due = [];
  if (actor.type === ACTOR_TYPE.character && allowed !== null && count >= allowed && !actor.statuses.has(COST.winded)) due.push("winded");
  if (actor.type === ACTOR_TYPE.character && crossedRoughGround(combatant.token, path) && !actor.statuses.has(COST.ground)) due.push("ground");
  if (AFRAID.some((id) => actor.statuses.has(id)) && !actor.statuses.has(COST.fear)) due.push("fear");
  await actor.setFlag(MODULE_ID, RUN_FLAG, { combatId: combat.id, round, count, due });
  if (due.length === 0) return;
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    whisper: judgesAndOwners(actor),
    content: renderRollCard({
      title: loc("title"),
      subtitle: actor.name,
      note: allowed === null || actor.type !== ACTOR_TYPE.character ? "" : loc("rounds", { count, allowed }),
      empty: due.map((risk) => loc(`${risk}.why`, { seen: risk === "fear" ? loc(`fear.${seenOnPath(combatant.token, path)}`) : "" })).join(" "),
      buttons: due.map((risk) => ({ action: SAVE_ACTION, label: loc(`${risk}.save`), icon: "fa-solid fa-dice-d20", data: { actorUuid: actor.uuid, risk, round }, tooltip: loc("saveTip") })),
    }),
  });
}

/** `endRun` with the party's tables held; with none loaded the round passes unread. */
const endRunRead = party.command(endRun, { refuse: refuseQuiet });

/**
 * A press on a save's button: a click throws it, a right click opens its board.
 * @param {{actor: Actor.Stored, risk: Risk, round: number, event: Event}} press
 * @returns {Promise<{ok: boolean}>}
 */
async function throwSave({ actor, risk, round, event }) {
  await proficiencyTermsReady();
  const owed = () => {
    const run = /** @type {Run | undefined} */ (actor.getFlag(MODULE_ID, RUN_FLAG));
    return run?.round === round && run.due.includes(risk) ? run : null;
  };
  if (!owed()) {
    notifyGuidance("warn", loc("stale"));
    return { ok: true };
  }
  /** @type {unknown} */
  const held = actor;
  const saver = /** @type {Saver} */ (held);
  const options = saveOptions(actor, risk);
  /** @type {ThrowEdit | null} */
  let edit = null;
  if (asksBoard(event)) {
    const row = saveRow(risk, actor.name, saver, SAVE, options);
    const edits = await askThrows({ title: loc(`${risk}.save`), rows: row ? [row] : [], event });
    if (!edits) return { ok: false };
    edit = edits[risk] ?? null;
  }
  const run = owed();
  if (!run) return { ok: true };
  const made = await editedSave(saver, SAVE, options, edit);
  const { roll, total, target, natural, success } = made;
  if (!roll || total === null || target === null) return { ok: false };
  await actor.setFlag(MODULE_ID, RUN_FLAG, { ...run, due: run.due.filter((one) => one !== risk) });
  if (!success) await actor.toggleStatusEffect(COST[risk], { active: true });
  await postInChatMode({
    speaker: ChatMessage.getSpeaker({ actor }),
    rolls: [/** @type {Roll} */ (roll)],
    content: renderRollCard({
      title: loc(`${risk}.save`),
      subtitle: actor.name,
      sections: [{
        rows: [{
          name: actor.name, total, target, detail: made.source, trace: traceLine(roll), decided: naturalDecidedLine({ natural, total, target, success: success === true }) ?? "", changed: made.changed,
          outcome: loc(`${risk}.${success ? "held" : "failed"}`), emphasis: success ? "success" : "failure",
        }],
      }],
    }),
  });
  return { ok: true };
}

/** `throwSave` with the party's tables held; a press with none loaded says so. */
const throwSaveRead = party.command(throwSave, { refuse: refuseCard });

/** @type {CardPress} */
const pressSave = async (button, event) => {
  const { actorUuid = "", risk, round } = button.dataset;
  const actor = await fromUuid(actorUuid);
  if (!(actor instanceof Actor) || !actor.isOwner || (risk !== "winded" && risk !== "ground" && risk !== "fear")) return { ok: false };
  return throwSaveRead({ actor: /** @type {Actor.Stored} */ (actor), risk, round: Number(round), event });
};

/**
 * A party rested a turn: nobody in it is winded any longer (RR p. 263).
 * @param {Parameters<typeof bodiesOf>[0]} formation
 * @returns {Promise<void>}
 */
export async function restTheWinded(formation) {
  for (const { actor } of bodiesOf(formation)) {
    if (conditionSet(actor.statuses).has(COST.winded)) await actor.toggleStatusEffect(COST.winded, { active: false });
  }
}

/** Register the hooks. Once, at `init`. */
export function registerRunning() {
  Hooks.on(TURN_ENDED_HOOK, (/** @type {Combat.Implementation} */ combat, /** @type {string} */ combatantId, /** @type {{round: number, path: Path}} */ turn) => {
    const combatant = isPrimaryGM() && automationOn("automateRunning") ? combat.combatants.get(combatantId) : null;
    const { actor } = combatant ?? {};
    if (!combatant || !actor || !ranThisTurn(actor, combatant.token, turn.path)) return;
    if (actor.type !== ACTOR_TYPE.character && AFRAID.every((id) => !actor.statuses.has(id))) return;
    endRunRead(combat, combatant, turn).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | a runner's turn could not be read`, error);
    });
  });
  Hooks.on("renderChatMessageHTML", (_message, html) => {
    bindCardButtons(elementOf(html), { [`[data-action="${SAVE_ACTION}"]`]: pressSave }, { board: true, spent: (result) => Boolean(/** @type {{ok?: boolean} | undefined} */ (result)?.ok), failed: "a runner's save failed" });
  });
}
