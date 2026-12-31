/* global game, Hooks, ui */
/**
 * The crossing's per-round driver: what the water or a squeeze asks at a member's
 * turn in a fight (RR ch. 6, Swimming and Drowning and Squeezing).
 *
 * On the primary GM's client, when a turn begins, it finds the crossing member
 * whose token is the current combatant's (`standsAs`: a member inside the party
 * token, or with no combatant, has no turn here) and
 *
 *  - for a member afloat with a throw to make, posts the prompt card
 *    (`crossing-prompt.mjs`), once for each round. Nothing rolls by itself: the
 *    card's Throw button, or the row's, throws.
 *  - for a squeezer, the same: the squeezing throw's prompt while they are
 *    working through, and a stuck member's escape prompt (one button for each
 *    way out) once for each round.
 *  - for a drowning member, counts one round of drowning, once for each round,
 *    and posts a card to the Judges the round the breath runs out, once. The
 *    module reports; hit points and a defeated status are the Judge's to write.
 *
 * A turn is lib's turn hook: a step back and the tracker re-sorting fire none,
 * and the stamps on the member's record (`promptedAt`, `drownedAt`, `thrownAt`) keep a
 * round from being acted on twice. Outside a fight nothing counts.
 *
 * Beside the turns, a fall of a member's hit points on a ledge puts their balance
 * save due (`onMemberHurt`), in a fight or out of one.
 */
import { automated } from "../lib/automations.mjs";
import { MODULE_ID } from "./constants.mjs";
import { formationSets, refuseAnswer, refuseCard } from "./rules.mjs";
import { standsAs } from "./deployment.mjs";
import { getFormation, getFormations } from "./formation-model.mjs";
import { DROWNING, ESCAPES, SQUEEZING, STUCK, SWIMMING, notLater, sameTurn, swimTick } from "./crossing-logic.mjs";
import { askCrossing, balanceFor, markBalanceDue, squeezeTargetTip, swimTargetTip, throwFor } from "./crossing.mjs";
import { SQUEEZE_KIND, SWIM_KIND, crossingMembers, crossingReadsReady, readCrossing, rowFor, writeMemberPatches } from "./crossing-record.mjs";
import { BALANCE_STEP, PROMPT_ACTION, postPrompt } from "./crossing-prompt.mjs";
import { asksBoard } from "../lib/throw-dialog.mjs";
import { requestCrossingThrow } from "./player-requests.mjs";
import { TURN_BEGAN_HOOK } from "../lib/constants.mjs";
import { onHpFall } from "../lib/status-effects.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { elementOf, isPrimaryGM, makeLoc } from "../lib/util.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** The breath-out card: to the Judges alone, saying whose breath it is and that nothing was written. */
function breathCard(name) {
  return renderRollCard({
    title: loc("crossing.prompt.breathTitle"),
    subtitle: name,
    empty: loc("crossing.prompt.breathOut", { name }),
  });
}

/**
 * A turn began on `combat` (lib's `TURN_BEGAN_HOOK`, which says one began and in
 * which round): for each open swim or squeeze crossing, act for the member whose
 * token is the combatant's. Only the primary GM's client acts.
 *
 * @param {Combat} combat
 * @param {string} combatantId the combatant whose turn began
 * @param {{round: number}} began the round the turn began in
 * @param {{primary?: Function}} [o] `primary` answers whether this client is the primary GM
 * @returns {Promise<{prompted: string[], counted: string[], breathOut: string[]}>} the member ids acted for
 */
export async function onTurnBegan(combat, combatantId, { round }, { primary = isPrimaryGM } = {}) {
  const combatant = primary() ? combat.combatants?.get?.(combatantId) : null;
  const open = Object.values(getFormations()).some((formation) => [SWIM_KIND, SQUEEZE_KIND].includes(readCrossing(formation)?.kind));
  // Only a seat that acts, with such a crossing open, loads the party's tables.
  if (!combatant || !open) return emptyDone();
  return driveTurn(combat, combatant, round);
}

/** What a turn that acted for nobody answers. */
const emptyDone = () => ({ prompted: [], counted: [], breathOut: [] });

/** The turn's work: an entry of the party set, whose refusal is an empty answer. */
const driveTurn = formationSets.party.command(async (combat, combatant, round) => {
  const done = emptyDone();
  const turn = { combatId: combat.id, round };
  for (const formation of Object.values(getFormations())) {
    await crossingReadsReady(formation);
    const crossing = readCrossing(formation);
    if (crossing?.kind !== SWIM_KIND && crossing?.kind !== SQUEEZE_KIND) continue;
    const entry = crossingMembers(formation).find((e) => standsAs(formation, e.member, combatant.token));
    if (!entry) continue;
    const actorId = entry.member.actorId;
    const record = crossing.members?.[actorId] ?? null;
    const seen = { ...entry, ...rowFor(formation, crossing, entry, { judge: true }) };
    if (crossing.kind === SQUEEZE_KIND) {
      const state = record?.state ?? SQUEEZING;
      const stuck = state === STUCK;
      if (!(stuck ? seen.row.escape.can : state === SQUEEZING && seen.row.can)) continue;
      if (sameTurn(record?.thrownAt, turn) || notLater(record?.promptedAt, turn)) continue;
      if (!(await writeMemberPatches(formation, crossing.id, [{ id: actorId, set: { promptedAt: turn } }]))) continue;
      await postPrompt({
        actor: entry.actor, combatId: turn.combatId, round: turn.round, alias: formation.name, formationId: formation.id, crossingId: crossing.id, actorId,
        ...(stuck
          ? { target: null, targetTip: "", steps: ESCAPES.filter((step) => seen.row.escape[step].can), tries: seen.row.escape.tries }
          : { target: seen.row.target, targetTip: squeezeTargetTip(seen.row), targetKey: "crossing.prompt.squeezeTarget" }),
      });
      done.prompted.push(actorId);
      continue;
    }
    if (record?.state === DROWNING) {
      const tick = swimTick({ member: record, turn, rounds: seen.row.drown.rounds });
      if (!tick) continue;
      if (!(await writeMemberPatches(formation, crossing.id, [{ id: actorId, set: tick.set }]))) continue;
      done.counted.push(actorId);
      if (tick.breathOut) {
        await postToJudges({ content: breathCard(entry.actor.name), speaker: { alias: formation.name } });
        done.breathOut.push(actorId);
      }
      continue;
    }
    if ((record?.state ?? SWIMMING) !== SWIMMING || !seen.row.can) continue;
    if (sameTurn(record?.thrownAt, turn) || notLater(record?.promptedAt, turn)) continue;
    if (!(await writeMemberPatches(formation, crossing.id, [{ id: actorId, set: { promptedAt: turn } }]))) continue;
    await postPrompt({
      actor: entry.actor, combatId: turn.combatId, round: turn.round, alias: formation.name,
      formationId: formation.id, crossingId: crossing.id, actorId, target: seen.row.target, targetTip: swimTargetTip(seen),
    });
    done.prompted.push(actorId);
  }
  return done;
}, { refuse: emptyDone });

/** The prompts a save answers: the system's own window asks for it, so the button has no board to open. */
const SAVE_STEPS = new Set([BALANCE_STEP, "wiggle"]);

/**
 * A player's press sent to the Judge's client; one whose board was closed or saved leaves the card's button to press again.
 * @param {import("./party-record.mjs").PartyRecord} formation
 * @param {string} actorId
 * @param {string|null} step
 * @param {unknown} event
 */
async function relayPrompt(formation, actorId, step, event) {
  const sent = await requestCrossingThrow(formation, actorId, step, event);
  return sent.held ? { ok: false } : sent;
}

/**
 * A press on a balance save's card, which is a Judge's own.
 * @param {import("./party-record.mjs").PartyRecord} formation
 * @param {string} actorId
 * @param {{crossingId: string, event: Event|null}} press
 */
async function pressBalance(formation, actorId, press) {
  if (!game.user.isGM) return { ok: false, refused: "notGM" };
  const saved = await balanceFor(formation, actorId, press);
  const said = `ACKS-FORMATION.crossing.refusal.${saved.refused}`;
  if (!saved.ok && game.i18n.has(said)) notifyGuidance("warn", game.i18n.localize(said));
  return saved;
}

/**
 * A press on a prompt card's Throw: the Judge's seat throws, a player's seat
 * relays the press for a member they own. A card from an earlier crossing is
 * refused as stale.
 *
 * An entry of the party set: the Judge's throw reads the crossing's figures,
 * and where the tables did not load nothing is thrown and the press says so.
 *
 * @returns {Promise<{ok: boolean, refused?: string}>}
 */
export const pressPrompt = formationSets.party.command(async (/** @type {{formationId: string, crossingId: string, actorId: string, step?: string|null, event?: Event|null}} */ { formationId, crossingId, actorId, step = null, event = null }) => {
  const formation = getFormation(formationId);
  const crossing = formation ? readCrossing(formation) : null;
  if (!crossing) return { ok: false, refused: "closed" };
  if (crossing.id !== crossingId) return { ok: false, refused: "stale" };
  if (asksBoard(event) && SAVE_STEPS.has(step ?? "")) return { ok: false };
  // A balance-save card goes to the Judges alone, so its press is a Judge's own.
  if (step === BALANCE_STEP) return pressBalance(formation, actorId, { crossingId, event });
  if (!game.user.isGM) return relayPrompt(formation, actorId, step, event);
  const edits = await askCrossing(formation, { actorId, step, event });
  if (!edits) return { ok: false };
  const result = await throwFor(formation, actorId, { crossingId, step, edits });
  const key = `ACKS-FORMATION.crossing.refusal.${result.refused}`;
  if (!result.ok && game.i18n.has(key)) notifyGuidance("warn", game.i18n.format(key, { name: game.actors?.get?.(actorId)?.name ?? "" }));
  return result;
}, { refuse: refuseCard });

/** Bind a rendered card's Throw button: any seat that sees the card may press it, and the press is checked where it is made. */
export function bindPromptCard(html) {
  const root = elementOf(html);
  if (!root) return;
  bindCardButtons(root, {
    [`[data-action="${PROMPT_ACTION}"]`]: (button, event) => pressPrompt({ formationId: button.dataset.formationId, crossingId: button.dataset.crossingId, actorId: button.dataset.actorId, step: button.dataset.step || null, event }),
  }, { board: true, spent: (result) => Boolean(result?.ok), failed: "a crossing prompt's throw failed" });
}

/**
 * A member's hit points fell: on the primary GM's client, each open obstacle
 * crossing that holds the actor as a member of a narrow or precarious ledge who
 * has thrown puts the member's balance save due and tells the Judges
 * (`markBalanceDue`). Nothing rolls. A member the crossing owes nothing is left
 * alone, and so is one whose save is already due, which a second blow does not
 * prompt again.
 *
 * @param {object} actor the creature whose hit points fell
 * @returns {Promise<string[]>} the formation ids whose crossing marked the member due
 */
export async function onMemberHurt(actor) {
  const marked = [];
  for (const formation of Object.values(getFormations())) {
    const crossing = readCrossing(formation);
    if (!crossing || crossingMembers(formation).every((e) => !(e.member.actorId === actor.id))) continue;
    const out = await putBalanceDue(formation, actor.id, { crossingId: crossing.id });
    if (out.ok) marked.push(formation.id);
  }
  return marked;
}

const putBalanceDue = formationSets.party.command(markBalanceDue, { refuse: refuseAnswer });

let registered = false;

/** Register the driver's hooks. Once, at `init`. */
export function registerCrossingDriver() {
  if (registered) return;
  registered = true;
  // Said once for the table, whoever dealt the damage: the primary GM's client alone.
  onHpFall(automated("automateCrossingTurns", (actor) => void onMemberHurt(actor).catch((error) => console.error(`${MODULE_ID} | a hurt member's balance save could not be put due`, error))), { where: () => isPrimaryGM() });
  Hooks.on(TURN_BEGAN_HOOK, automated("automateCrossingTurns", (combat, combatantId, began) => onTurnBegan(combat, combatantId, began)
    .catch((error) => console.error(`${MODULE_ID} | a swimmer's turn could not be driven`, error))));
  Hooks.on("renderChatMessageHTML", (_message, html) => bindPromptCard(html));
}
