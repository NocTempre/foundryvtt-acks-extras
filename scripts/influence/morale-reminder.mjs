// @ts-check
/* global game, Hooks, fromUuid */
/**
 * As a round ends, one card to the Judges with a row for each group whose
 * morale roll is due (RR p. 307). A row's button rolls it with what the fight
 * answers filled in; a right click opens the morale page on it instead. A mount's
 * row also carries the calming its rider may spend an action on (RR p. 308),
 * which brings the roll back as the next round ends.
 */
import { automated } from "../lib/automations.mjs";
import { MODULE_ID } from "./constants.mjs";
import { CALMED_FLAG, CHECKS_TABLE, WATCH_FLAG, calmedOf, roundEnd } from "./morale-fight.mjs";
import { MORALE_DOC } from "./printed.mjs";
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { ensure } from "../lib/tables.mjs";
import { asksBoard } from "../lib/throw-dialog.mjs";
import { isPrimaryGM, makeLoc } from "../lib/util.mjs";

/** @typedef {(actor: unknown) => unknown} MoralePress */

/** The world setting that turns the card on. */
export const SETTING_REMINDER = "moraleReminder";

const ACTION = "acksExtrasMoraleDue";
const CALM_ACTION = "acksExtrasMoraleCalm";
const loc = makeLoc("ACKS-INFLUENCE");

/**
 * The card's row for a roll that is due.
 * @param {import("./morale-fight.mjs").DueRoll} due
 * @param {string} combatId
 * @returns {import("../lib/roll-card.mjs").RollCardRow}
 */
const rowOf = ({ group, speaker, hp, rider }, combatId) => ({
  name: speaker.token?.baseActor?.name ?? speaker.name ?? "",
  total: hp ? loc("moraleDue.hp", { value: hp.value, max: hp.max }) : loc("moraleDue.felled", { felled: group.felled, start: group.start }),
  actions: [
    { action: ACTION, label: loc("moraleDue.roll"), rolls: true, tooltip: loc("moraleDue.tip"), data: { actorUuid: speaker.actor?.uuid ?? "" } },
    ...(rider === null ? [] : [{ action: CALM_ACTION, label: loc("moraleDue.calm"), tooltip: loc("moraleDue.calmTip", { rider }), data: { actorUuid: speaker.actor?.uuid ?? "", combatId } }]),
  ],
});

/**
 * Keep the groups as a round's end leaves them, read before any wait so a blow
 * struck meanwhile counts in the next round, and post the card where a roll is due.
 * @param {Combat.Implementation} combat
 * @param {boolean} fought  whether a round was fought, and not the fight begun
 */
async function onRoundEnd(combat, fought) {
  const { due: readDue, watched } = roundEnd(combat);
  await combat.update(/** @type {Combat.UpdateData} */ ({ flags: { [MODULE_ID]: { [WATCH_FLAG]: watched, [CALMED_FLAG]: [] } } }));
  if (!fought) return;
  await ensure(MORALE_DOC, [CHECKS_TABLE]);
  const due = readDue();
  if (due.length === 0) return;
  const content = renderRollCard({
    title: loc("moraleDue.title"),
    sections: [{ rows: due.map((each) => rowOf(each, combat.id ?? "")) }],
    labels: { total: loc("moraleDue.losses") },
  });
  await postToJudges({ content });
}

/**
 * Note a mount its rider calmed: its morale roll is due again as this round ends.
 * @param {HTMLElement} button
 */
async function calm(button) {
  const { actorUuid = "", combatId = "" } = button.dataset;
  /** @type {unknown} */
  const held = game.combats.get(combatId);
  const combat = /** @type {Combat.Implementation | undefined} */ (held);
  if (!combat) return;
  await combat.update(/** @type {Combat.UpdateData} */ ({ flags: { [MODULE_ID]: { [CALMED_FLAG]: [...new Set([...calmedOf(combat), actorUuid])] } } }));
  notifyGuidance("info", loc("moraleDue.calmed"));
}

/** @returns {unknown} whether the world setting asks for the card */
const reminds = () => /** @type {{get: (scope: string, key: string) => unknown}} */ (game.settings).get(MODULE_ID, SETTING_REMINDER);

/**
 * Listen for the ends of rounds and for the card's presses.
 * @param {{roll: MoralePress, open: MoralePress}} presses  what a click and a right click do
 */
export function installMoraleReminder({ roll, open }) {
  Hooks.on("combatTurnChange", automated("moraleReminder", (combat, prior, current) => {
    const { round: from } = prior;
    if (current.round <= from || !isPrimaryGM() || !reminds()) return;
    onRoundEnd(combat, from > 0).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | the morale rolls due could not be read`, error);
    });
  }));
  Hooks.on("renderChatMessageHTML", (_message, html) => {
    bindCardButtons(html, {
      [`[data-action="${ACTION}"]`]: async (button, event) => {
        /** @type {unknown} */
        const actor = await fromUuid(/** @type {`Actor.${string}`} */ (button.dataset["actorUuid"]));
        if (actor) await (asksBoard(event) ? open(actor) : roll(actor));
      },
      [`[data-action="${CALM_ACTION}"]`]: (button) => calm(button),
    }, { board: true });
  });
}
