/* global game, Roll */
/**
 * The turn plan's generic ability throw (JJ ch. 2, Sequence of Play): a held
 * ability's throw that states a duration, locked as a member's choice for that
 * long. An activity's `length` is per activity, so the choice is registered
 * twice: `abilityThrowRound` for a throw whose duration is one round, which
 * resolves on the Round press, and `abilityThrow` for every other duration
 * counted in whole turns, which resolves when its last turn ends.
 *
 * A member's choices are the throws of that member's own held abilities
 * (`actor.items`, so unlinked members read as every other activity reads them)
 * whose roll states a duration (`durationOf`); a throw that states none is not
 * offered, and a duration with no conversion to turns in `lib/time-unit.mjs`
 * (a week or longer) is not offered either. A throw a surface of the
 * formation already offers, through a party check or the crossing, or that
 * scene search's searching takes, is left out (`isCoveredThrow`).
 *
 * Resolving throws through the ability's own roll path (`evaluateThrow`) on the
 * seat of the user who locked the entry, and falls back to this client where
 * that seat does not answer. No result posts on its own: the press's results
 * land on one card whispered to the Judges (`postThrowCard`).
 */
import { makeLoc } from "../lib/util.mjs";
import { itemHasCapability } from "../lib/capabilities.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { executeAsUser, registerHandler } from "../lib/sockets.mjs";
import { isCoveredThrow, registerTurnActivity } from "../lib/turn-activities.mjs";
import { roundsPerTurn, turnSeconds, turnsPerDay, turnsPerHour } from "../lib/time-unit.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { PROFICIENCY_QUERIES } from "../lib/typed-modifiers.mjs";
import { citeOf, durationOf, durationText, evaluateThrow, keyOf, labelOf, measures, rollsOf, throwOutcome } from "../abilities/ability-rolls.mjs";
import { CLIMB_CHECK } from "./crossing-logic.mjs";
import { boundChecks } from "./party-rolls.mjs";
import { rowFor } from "./audit-roll.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** The activity for a throw that takes one round. */
export const THROW_ROUND_KEY = "abilityThrowRound";

/** The activity for a throw that takes whole turns. */
export const THROW_KEY = "abilityThrow";

/** The socket handler that makes a throw on the seat that locked it. */
const THROW_HANDLER = "planAbilityThrow";

/** How long the turn waits on the locker's seat before throwing here instead, in milliseconds. */
const SEAT_WAIT_MS = 10000;

/**
 * Ask a seat to make a throw. A window that never answers (a seat marked
 * active with no lead window) must not hold the press, so the wait is bounded
 * and an unanswered ask reads as undefined; a late answer is harmless, since
 * the seat posts nothing.
 */
function askSeat(userId, request) {
  let timer;
  const unanswered = new Promise((resolve) => { timer = setTimeout(() => resolve(undefined), SEAT_WAIT_MS); });
  return Promise.race([executeAsUser(THROW_HANDLER, userId, request), unanswered]).finally(() => clearTimeout(timer));
}

/**
 * A duration in whole dungeon turns, rounded up, or null where `lib/time-unit.mjs`
 * has no conversion for the unit.
 * @param {{amount: number, unit: string}} duration `durationOf`'s answer
 * @returns {number|null}
 */
export function durationTurns({ amount, unit }) {
  const exact = {
    rounds: amount / roundsPerTurn(),
    turns: amount,
    minutes: (amount * 60) / turnSeconds(),
    hours: amount * turnsPerHour(),
    days: amount * turnsPerDay(),
  }[unit];
  return Number.isFinite(exact) ? Math.max(1, Math.ceil(exact - 1e-9)) : null;
}

/** Whether a duration is one round, the length the Round press resolves. */
const isOneRound = ({ amount, unit }) => unit === "rounds" && amount === 1;

/** What the formation's own surfaces take: a party check's matches, and the crossing's proficiencies. */
const crossingQueries = [CLIMB_CHECK, ...Object.values(PROFICIENCY_QUERIES)];
const formationTakes = (item) =>
  boundChecks(item).length > 0 ||
  crossingQueries.some(({ capability, token, pattern }) => itemHasCapability(item, capability ?? token) || pattern?.test(String(item.name ?? "")));

/**
 * The throws a member's held abilities offer the plan, each with the turns it
 * takes: one per roll that states a duration, is not covered and converts.
 * @param {Actor} actor
 * @param {object} ctx
 * @returns {Array<{id: string, item: Item, roll: object, rollKey: string, duration: object, turns: number, label: string}>}
 */
function heldThrows(actor, ctx) {
  const found = [];
  for (const item of [...(actor?.items ?? [])]) {
    if (item.type !== ITEM_TYPE.ability) continue;
    rollsOf(item).forEach((roll, i) => {
      const duration = durationOf(roll);
      if (!duration || isCoveredThrow(item, roll, ctx)) return;
      const turns = durationTurns(duration);
      if (turns == null) return;
      const rollKey = keyOf(roll, i);
      found.push({ id: `${item.id}:${encodeURIComponent(rollKey)}`, item, roll, rollKey, duration, turns, label: item.name });
    });
  }
  // An ability with several such throws names each by its throw's own label.
  for (const row of found) {
    if (found.some((other) => other !== row && other.item === row.item)) row.label = `${row.item.name} — ${labelOf(row.roll)}`;
  }
  return found;
}

/** The option a throw is offered as: its id, the ability's name, and its length with the page the world imported one from. */
function optionOf(held) {
  const time = game.i18n.format("ACKS-ABILITIES.roll.duration", { time: durationText(held.duration) });
  const cite = citeOf(held.item);
  return { id: held.id, itemId: held.item.id, rollKey: held.rollKey, label: held.label, tip: cite ? `${time} (${cite})` : time };
}

/** One registration: `round` is the one-round throws, otherwise every other length. */
function registerThrow(key, round) {
  const among = (actor, ctx) => heldThrows(actor, ctx).filter((held) => isOneRound(held.duration) === round);
  const heldFor = (actor, option, ctx) => among(actor, ctx).find((held) => held.id === option?.id) ?? null;
  registerTurnActivity({
    key,
    pace: round ? "hasty" : "methodical",
    ...(round ? { length: "round" } : {}),
    label: "ACKS-FORMATION.plan.activity.abilityThrow",
    covers: [formationTakes],
    options: (actor, ctx) => among(actor, ctx).map(optionOf),
    turns: (actor, option, ctx) => heldFor(actor, option, ctx)?.turns ?? null,
    blocked: (actor, option, ctx) => {
      const held = heldFor(actor, option, ctx);
      if (!held) return null;
      const verdict = throwOutcome(held.roll, actor, held.item);
      const noFigure = verdict.outcome === "throw" && !measures(held.roll) && verdict.target == null;
      return verdict.outcome === "none" || noFigure ? "noThrow" : null;
    },
    resolve: async (actor, option, _ctx, entry) => {
      const request = { actorId: actor.id, itemId: option.itemId, rollKey: option.rollKey };
      // The locker's own seat throws; a seat that does not answer leaves the throw to this client.
      const answered = entry?.by ? await askSeat(entry.by, request) : undefined;
      const made = answered === undefined ? await makeThrow(request) : answered;
      return made ?? { name: actor.name };
    },
  });
}

/**
 * Register the two ability-throw activities. Called once at init on every
 * client: the column and a player's own refusal read them where the plan is shown.
 */
export function registerThrowActivities() {
  registerThrow(THROW_ROUND_KEY, true);
  registerThrow(THROW_KEY, false);
}

/**
 * Make one throw on this client, through the ability's roll path without a
 * dialog or a post of its own.
 * @param {{actorId: string, itemId: string, rollKey: string}} request
 * @returns {Promise<{row: object, roll: object|null}|null>} the card's row and the dice as data; null where the ability or its throw is gone
 */
async function makeThrow({ actorId, itemId, rollKey }) {
  const actor = game.actors.get(actorId);
  const item = actor?.items.get(itemId);
  const evaluated = item ? await evaluateThrow(item, rollKey) : null;
  if (!evaluated) return null;
  return { row: rowFor(actor, item, evaluated), roll: evaluated.evaluated?.toJSON?.() ?? null };
}

/** Register the handler a lock's seat answers the throw by. Called at init on every client. */
export function registerThrowSocket() {
  // Only the Judge's client asks; a call a player sent (`requestUserId` set) is refused.
  registerHandler(THROW_HANDLER, ({ requestUserId = null, ...request } = {}) => (requestUserId ? null : makeThrow(request)));
}

/**
 * Post the ability throws a press resolved, if any, as one card to the Judges,
 * with the members whose throw could not be made named in its footnote.
 * @param {object} formation
 * @param {object[]} results `resolveDue`'s results
 */
export async function postThrowCard(formation, results) {
  const mine = (results ?? []).filter((r) => (r.key === THROW_KEY || r.key === THROW_ROUND_KEY) && r.status === "resolved");
  if (!mine.length) return;
  const made = mine.filter((r) => r.result?.row);
  const unmade = mine.filter((r) => !r.result?.row).map((r) => r.result?.name ?? "?");
  const html = renderRollCard({
    title: loc("plan.throw.title"),
    subtitle: formation.name,
    sections: [{ rows: made.map((r) => r.result.row) }],
    footnote: unmade.length ? loc("plan.throw.notThrown", { names: unmade.join(", ") }) : undefined,
  });
  const rolls = made.map((r) => r.result.roll).filter(Boolean).map((data) => Roll.fromData(data));
  await postToJudges({ content: html, rolls, speaker: { alias: formation.name } });
}
