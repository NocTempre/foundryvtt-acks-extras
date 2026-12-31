// @ts-check
/* global game, Hooks, fromUuid */
/**
 * Hidden standing on a reaction roll. The roller's own card leaves the hidden
 * rows out; the Judge's seat works the same roll again with them and whispers
 * it to the Judges. Every reaction is passed to that seat, whether or not a
 * hidden row bears on it, so the passing tells a player nothing.
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { factionsControlling, factionsOfMember, isFaction, standingFor, subjectsOfActor } from "./standing.mjs";
import { districtUnder } from "./influence-listener.mjs";
import {
  INFLUENCE_ATTITUDE_LABELS, INFLUENCE_DOC, INFLUENCE_NEUTRAL_INDEX, INFLUENCE_RESULTS, INFLUENCE_TONE, TONE_PAGES, isReactionMode,
} from "../influence/constants.mjs";
import { toneBands } from "../influence/printed.mjs";
import { reactionReached } from "../influence/reaction-result.mjs";
import { influenceSets } from "../influence/rules.mjs";
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { signed } from "../lib/frame-model.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { executeAsGM, registerHandler, senderOwns } from "../lib/sockets.mjs";
import { makeLoc } from "../lib/util.mjs";

const HIDDEN_ROLL_PREFIX = `${LANG_PREFIX}.hiddenRoll`;
const loc = makeLoc(HIDDEN_ROLL_PREFIX);
const ACTION = "acksExtrasHiddenStanding";
const HANDLER = "hiddenStandingRoll";

/** @typedef {{uuid: string, name: string, items: Iterable<{type: string, system: {targetUuid?: string}, update: (changes: object) => Promise<unknown>}>}} Party */
/** @typedef {(typeof INFLUENCE_TONE)[keyof typeof INFLUENCE_TONE]} Tone */
/** @typedef {{actorUuid: string, targetUuid: string, tone: Tone | null, attempt: number, natural: number, total: number, start: number}} Thrown a finished reaction, as the roller's seat tells it */
/** @typedef {{actor: Party | null, target: Party | null, mode?: string | null, tone?: Tone, attempt?: number, natural: number, total: number, startAttitude?: number}} RollEvent */
/** @typedef {{name: string, value: number}} HiddenRow */

/** @param {string} uuid */
const partyOf = async (uuid) => /** @type {Party | null} */ (/** @type {unknown} */ (uuid ? await fromUuid(/** @type {`Actor.${string}`} */ (uuid)) : null));

/**
 * The hidden standing that bears on a reaction: from the target, the
 * organisations it belongs to, and those holding the quarter the roller is in.
 * @param {Party} actor
 * @param {Party | null} target
 * @returns {HiddenRow[]}
 */
function hiddenRows(actor, target) {
  const region = districtUnder(actor);
  const factions = new Set([
    ...(isFaction(target) ? [target] : []),
    ...factionsOfMember(target?.uuid),
    ...(region ? factionsControlling(region.uuid) : []),
  ]);
  const subjects = subjectsOfActor(actor);
  return [...factions]
    .map((faction) => ({ name: faction?.name ?? "", value: standingFor(faction, subjects, { hidden: true }) }))
    .filter((row) => row.value);
}

/**
 * The attitude a total gives on the tone's page, or null where the page names none.
 * @param {Thrown} thrown
 * @param {number} total
 * @returns {number | null}
 */
function attitudeAt({ tone, attempt, natural, start }, total) {
  if (!tone) return null;
  const bands = toneBands(TONE_PAGES[tone].reaction, INFLUENCE_RESULTS.map((r) => r.key), INFLUENCE_DOC);
  const { band, reached } = reactionReached(bands, { total, natural, continuing: attempt > 0, start });
  return band ? reached : null;
}

/**
 * @param {Tone | null} tone
 * @param {number | null} rung
 * @returns {string}
 */
function attitudeName(tone, rung) {
  const key = tone && rung !== null ? INFLUENCE_ATTITUDE_LABELS[tone][rung] : undefined;
  return key ? game.i18n.localize(key) : "";
}

/**
 * Whisper the Judges the roll with its hidden standing. Runs on the Judge's seat; posts nothing where none bears, or for a sender who does not own the roller.
 * @param {Thrown & {requestUserId?: string | null}} thrown
 */
async function tellJudges({ requestUserId = null, ...thrown }) {
  const [actor, target] = await Promise.all([partyOf(thrown.actorUuid), partyOf(thrown.targetUuid)]);
  const rows = actor && senderOwns(requestUserId, /** @type {never} */ (actor)) ? hiddenRows(actor, target) : [];
  if (!actor || !rows.length) return;
  await influenceSets["roller"]?.load();
  const total = rows.reduce((sum, row) => sum + row.value, thrown.total);
  const rung = attitudeAt(thrown, total);
  const data = { actorUuid: actor.uuid, targetUuid: thrown.targetUuid, tone: thrown.tone ?? "", rung: String(rung ?? "") };
  await postToJudges({
    content: renderRollCard({
      title: loc("title"),
      subtitle: [actor.name, target?.name].filter(Boolean).join(" → "),
      sections: [{
        rows: [
          { name: loc("saw"), total: thrown.total, outcome: attitudeName(thrown.tone, attitudeAt(thrown, thrown.total)) },
          ...rows.map((row) => ({ name: loc("row", { name: row.name }), total: signed(row.value) })),
          { name: loc("total"), total, outcome: attitudeName(thrown.tone, rung), emphasis: "neutral" },
        ],
      }],
      buttons: rung === null || !target ? [] : [{ action: ACTION, label: loc("use"), icon: "fa-solid fa-check", data }],
    }),
  });
}

/**
 * Give the target the attitude the hidden total earned, on the relationship the roll stored.
 * @param {HTMLElement} button
 * @returns {Promise<boolean>} whether the relationship was changed
 */
async function applyResult(button) {
  const { actorUuid = "", targetUuid = "", tone = "", rung = "" } = button.dataset;
  const [actor, target] = await Promise.all([partyOf(actorUuid), partyOf(targetUuid)]);
  const stored = [...(actor?.items ?? [])].find((item) => item.type === `${MODULE_ID}.attitude` && item.system.targetUuid === targetUuid);
  if (!actor || !target || !stored) {
    notifyGuidance("warn", loc("noAttitude"));
    return false;
  }
  const attitude = Number(rung);
  await stored.update({ "system.attitude": attitude, "system.cowed": tone === INFLUENCE_TONE.INTIMIDATION && attitude > INFLUENCE_NEUTRAL_INDEX });
  notifyGuidance("info", loc("used", { target: target.name, actor: actor.name, attitude: attitudeName(/** @type {Tone} */ (tone), attitude) }));
  return true;
}

registerHandler(HANDLER, (payload) => tellJudges(/** @type {Parameters<typeof tellJudges>[0]} */ (payload)));

/** Pass every finished reaction to the Judge's seat, and bind the card's button (called from the init hook). */
export function installHiddenStanding() {
  Hooks.on(/** @type {never} */ ("acksExtras.influenceRollComplete"), /** @type {never} */ ((/** @type {RollEvent} */ event) => {
    const { actor, target, mode = null, tone = null, attempt = 0, natural, total, startAttitude = INFLUENCE_NEUTRAL_INDEX } = event;
    if (!actor || !isReactionMode(mode) || !game.users.activeGM || !game.user.hasPermission("QUERY_USER")) return;
    const thrown = { actorUuid: actor.uuid, targetUuid: target?.uuid ?? "", tone: mode ? null : tone, attempt, natural, total, start: startAttitude };
    executeAsGM(HANDLER, thrown).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | hidden standing could not be told`, error);
    });
  }));
  Hooks.on("renderChatMessageHTML", (_message, html) => {
    bindCardButtons(html, { [`[data-action="${ACTION}"]`]: { run: applyResult, spent: Boolean } });
  });
}
