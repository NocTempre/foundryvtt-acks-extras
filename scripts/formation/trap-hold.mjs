// @ts-check
/* global Hooks, Roll, game */
/**
 * A trap that holds whom it catches: each round after the first, the held throw
 * their save to break free, and those who fail take its damage grown by its
 * dice for every round gone by. Its card carries the next round's button.
 */
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { askThrows, editedSave, saveRow } from "../lib/throw-dialog.mjs";
import { docOf, makeLoc } from "../lib/util.mjs";
import { getFormation, memberActorById } from "./formation-model.mjs";

/** @typedef {{damageFormula: string, growth: string, holds: boolean, saveKey: string}} HoldTier */
/** @typedef {{name: string, uuid: string, system: {tier: HoldTier}}} TrapLike */
/** @typedef {{id: string, name: string}} PartyLike */
/** @typedef {import("../lib/throw-dialog.mjs").Saver} Saver */
/** @typedef {import("../lib/roll-card.mjs").RollCardRow} CardRow */

const LANG_PREFIX = "ACKS-FORMATION.traps";
const loc = makeLoc(LANG_PREFIX);
const ACTION = "acksExtrasTrapRound";
const DIE = /^(?<n>\d*)d(?<faces>\d+)$/iu;

/** How many dice a matched pool throws, one where it prints no count. */
const many = (/** @type {Record<string, string | undefined>} */ pool) => Math.max(1, Number(pool["n"]));

/**
 * The dice of a round: the first round's, and the growth once more for each round after it.
 * @param {string} first
 * @param {string} growth
 * @param {number} round
 */
export function roundDice(first, growth, round) {
  const times = Math.max(0, round - 1);
  if (!growth.trim() || !times) return first.trim();
  const [a, b] = [first, growth].map((one) => DIE.exec(one.trim())?.groups);
  const more = b ? `${many(b) * times}d${b["faces"]}` : `${times} * (${growth.trim()})`;
  if (a && b && a["faces"] === b["faces"]) return `${many(a) + many(b) * times}d${a["faces"]}`;
  return first.trim() ? `${first.trim()} + ${more}` : more;
}

/**
 * The button of the next round a trap holds somebody, none where it holds nobody.
 * @param {unknown} trap its item
 * @param {unknown} party the formation it caught
 * @param {string[]} held actor ids
 * @param {number} round the round that button is for
 */
export function holdButtons(trap, party, held, round) {
  const { uuid, system: { tier } } = /** @type {TrapLike} */ (trap);
  if (!tier.holds || !held.length) return [];
  return [{ action: ACTION, label: loc("holdNext", { round }), rolls: true, data: { trap: uuid, formation: /** @type {PartyLike} */ (party).id, held: held.join(" "), round } }];
}

/**
 * One of the held in a round: their save to break free, else the harm.
 * @param {Saver & {name: string}} actor
 * @param {string} saveKey "" where the trap allows none
 * @param {string} formula
 * @param {import("../lib/throw-dialog.mjs").ThrowEdit} [edit]
 */
async function oneRound(actor, saveKey, formula, edit) {
  /** @type {CardRow[]} */
  const rows = [];
  /** @type {Roll[]} */
  const rolls = [];
  const thrown = saveKey ? await editedSave(actor, saveKey, { magical: false }, edit ?? null) : null;
  const free = thrown?.success === true;
  if (thrown?.roll) rolls.push(/** @type {Roll} */ (thrown.roll));
  if (thrown) rows.push({ name: actor.name, total: thrown.total ?? "—", ...(thrown.target === null ? {} : { target: thrown.target }), changed: thrown.changed, detail: loc("saveDetail", { save: game.i18n.localize(`ACKS.saves.${saveKey}.long`) }), outcome: loc(free ? "breaksFree" : "stillHeld"), emphasis: free ? "success" : "failure" });
  if (!free && formula) {
    const harm = await new Roll(formula).evaluate();
    rolls.push(harm);
    rows.push({ name: loc("damageTo", { name: actor.name }), total: harm.total, detail: formula, outcome: loc("damageOutcome"), emphasis: "failure" });
  }
  return { rows, rolls, free };
}

/**
 * One round of those a trap holds: who breaks free, and what the rest take. A right click opens each throw first.
 * @param {HTMLElement} button
 * @param {Event} event
 */
async function holdRound({ dataset }, event) {
  const trap = /** @type {TrapLike | null} */ (/** @type {unknown} */ (docOf(dataset["trap"] ?? "")));
  /** @type {unknown} */
  const party = getFormation(dataset["formation"] ?? "");
  const formation = /** @type {PartyLike | null} */ (party);
  if (!trap || !formation) return;
  const { tier } = trap.system;
  const round = Number(dataset["round"]);
  const title = loc("holdTitle", { trap: trap.name, round });
  const caught = (dataset["held"] ?? "").split(" ").flatMap((id) => {
    const actor = /** @type {(Saver & {name: string}) | null} */ (/** @type {unknown} */ (memberActorById(formation, id)));
    return actor ? [{ id, actor }] : [];
  });
  const throws = caught.flatMap(({ id, actor }) => (tier.saveKey ? saveRow(id, actor.name, actor, tier.saveKey, { magical: false }) ?? [] : []));
  const edits = await askThrows({ title, rows: throws, event });
  if (!edits) return;
  const formula = roundDice(tier.damageFormula, tier.growth, round);
  const came = [];
  for (const { id, actor } of caught) came.push({ id, ...(await oneRound(actor, tier.saveKey, formula, edits[id])) });
  const rows = came.flatMap((one) => one.rows);
  const rolls = came.flatMap((one) => one.rolls);
  const held = came.filter(({ free }) => !free).map(({ id }) => id);
  await postToJudges({
    speaker: { alias: formation.name }, rolls,
    content: renderRollCard({ title, subtitle: formation.name, sections: rows.length ? [{ rows }] : [], footnote: loc("damageIsReported"), buttons: holdButtons(trap, formation, held, round + 1) }),
  });
}

/** Bind the next round's button, on a Judge's seat. Called once. */
export function installTrapHold() {
  Hooks.on("renderChatMessageHTML", (_message, html) => {
    if (game.user.isGM) bindCardButtons(html, { [`[data-action="${ACTION}"]`]: { board: true, run: holdRound } });
  });
}
