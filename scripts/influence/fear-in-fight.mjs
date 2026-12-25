// @ts-check
/* global game, Hooks, fromUuid */
/**
 * Fear carried into a fight (JJ p. 86): as a fight begins, one card to the
 * Judges names each combatant that intimidation holds and offers the condition
 * it starts with. The press is the Judge's, since the page asks who began it.
 */
import { automationOn } from "../lib/automations.mjs";
import { INFLUENCE_NEUTRAL_INDEX, MODULE_ID, attitudeLabels } from "./constants.mjs";
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { conditionNameKey } from "../lib/status-effects.mjs";
import { isPrimaryGM, makeLoc } from "../lib/util.mjs";

const ACTION = "acksExtrasFearStart";
const loc = makeLoc("ACKS-INFLUENCE");

/** @typedef {{targetUuid?: string | null, attitude?: number, cowed?: boolean}} Attitude */
/** @typedef {{name: string, uuid: string, rung: number}} Cowed */

/**
 * The combatants intimidation holds, each at the highest rung another combatant won.
 * @param {Array<Actor.Implementation>} actors  those in the fight
 * @returns {Cowed[]}
 */
export function cowedAmong(actors) {
  const attitudes = actors
    .flatMap((actor) => actor.items.filter((item) => String(item.type) === `${MODULE_ID}.attitude`))
    .map((item) => /** @type {Attitude} */ (/** @type {unknown} */ (item.system)));
  return actors.flatMap((actor) => {
    const { name } = actor;
    const uuid = String(actor.uuid);
    const rung = Math.max(0, ...attitudes.filter((held) => held.cowed && held.targetUuid === uuid).map((held) => held.attitude ?? 0));
    return rung > INFLUENCE_NEUTRAL_INDEX ? [{ name, uuid, rung }] : [];
  });
}

/**
 * The condition a held creature starts a fight with: frightened from the top rung, faltering below it.
 * @param {number} rung
 * @returns {string}
 */
const conditionAt = (rung) => (rung === attitudeLabels({ cowed: true }).length - 1 ? "frightened" : "faltering");

/**
 * @param {Combat.Implementation} combat
 */
async function askOfFear(combat) {
  const actors = new Map(combat.combatants.contents.flatMap(({ actor }) => (actor ? [[actor.uuid, actor]] : [])));
  const cowed = cowedAmong([...actors.values()]);
  if (cowed.length === 0) return;
  const rows = cowed.map(({ name, uuid, rung }) => ({
    name,
    total: game.i18n.localize(attitudeLabels({ cowed: true })[rung] ?? ""),
    actions: [{ action: ACTION, label: game.i18n.localize(conditionNameKey(conditionAt(rung))), tooltip: loc("fearStart.tip"), data: { actorUuid: uuid, condition: conditionAt(rung) } }],
  }));
  await postToJudges({ content: renderRollCard({ title: loc("fearStart.title"), sections: [{ rows }], labels: { total: loc("fearStart.attitude") } }) });
}

/** Listen for a fight's first round and for the card's presses. */
export function installFearInFight() {
  Hooks.on("combatTurnChange", (combat, prior, current) => {
    if (prior.round > 0 || current.round < 1 || !isPrimaryGM() || !automationOn("automateFearInFight")) return;
    askOfFear(combat).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | the fear carried into a fight could not be read`, error);
    });
  });
  Hooks.on("renderChatMessageHTML", (_message, html) => {
    bindCardButtons(html, {
      [`[data-action="${ACTION}"]`]: async (button) => {
        const { actorUuid = "", condition = "" } = button.dataset;
        const actor = /** @type {Actor.Implementation | null} */ (/** @type {unknown} */ (await fromUuid(/** @type {`Actor.${string}`} */ (actorUuid))));
        await actor?.toggleStatusEffect(condition, { active: true });
      },
    });
  });
}
